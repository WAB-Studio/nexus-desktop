//! A command reaches its app as an MCP tool call signed with the Supabase access token (command id
//! included). A 401 refreshes the session once; a second one asks to sign in again. A tool error is
//! `Failed` and an app that doesn't answer or answers 503 is `Unavailable` (queue). Against an in-process
//! rmcp server and a fake Supabase Auth.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};

use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::http::request::Parts;
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use nexus_lib::adapters::mcp::{McpConnector, McpServers, McpTools};
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::core::command::Command;
use nexus_lib::ports::{ModuleConnector, PortError, SecretStore};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, ServerCapabilities,
    ServerConfig as ServerInfo,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::{
    StreamableHttpService, session::local::LocalSessionManager,
};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

#[derive(Default)]
struct FakeSecrets(Mutex<HashMap<String, String>>);

impl SecretStore for FakeSecrets {
    fn get(&self, key: &str) -> Result<Option<String>, PortError> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

/// `record` echoes what it got; `reject` fails like an app refusing the data.
#[derive(Clone)]
struct FakeApp;

impl ServerHandler for FakeApp {
    fn get_info(&self) -> ServerInfo {
        ServerInfo::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        if request.name == "reject" {
            return Ok(CallToolResult::error(vec![ContentBlock::text("bad amount")]).into());
        }
        let parts = context.extensions.get::<Parts>().unwrap();
        Ok(CallToolResult::structured(json!({
            "tool": request.name,
            "arguments": request.arguments,
            "authorization": parts.headers["authorization"].to_str().unwrap(),
            "commandId": context.meta.get("nexus/commandId"),
        }))
        .into())
    }
}

/// The only access token the apps accept right now; `None` is someone they no longer let in.
type Valid = Arc<Mutex<Option<String>>>;

async fn check_bearer(State(valid): State<Valid>, request: Request, next: Next) -> Response {
    let bearer = valid.lock().unwrap().clone().map(|t| format!("Bearer {t}"));
    let sent = request.headers().get("authorization");
    if bearer.is_none() || sent.and_then(|h| h.to_str().ok()) != bearer.as_deref() {
        return (StatusCode::UNAUTHORIZED, [("www-authenticate", "Bearer")]).into_response();
    }
    next.run(request).await
}

/// Supabase Auth: a sign-in gives `jwt-1`, each refresh the next number.
fn tokens(access_token: &str) -> Json<Value> {
    Json(json!({
        "access_token": access_token,
        "refresh_token": format!("refresh-{access_token}"),
        "expires_at": 4_000_000_000u64,
        "user": { "email": "wilson@example.com" },
    }))
}

/// Serves the apps (`/app/mcp`, and `/down/mcp` always 503) and Supabase Auth on one port.
async fn serve(valid: Valid) -> String {
    let service = StreamableHttpService::new(
        || Ok(FakeApp),
        LocalSessionManager::default().into(),
        Default::default(),
    );
    let refreshes = Arc::new(Mutex::new(1));
    let router = Router::new()
        .route_service("/app/mcp", service)
        .layer(middleware::from_fn_with_state(valid, check_bearer))
        .route(
            "/down/mcp",
            post(|| async {
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({ "error": "unavailable" })),
                )
            }),
        )
        .route("/auth/v1/verify", post(|| async { tokens("jwt-1") }))
        .route(
            "/auth/v1/token",
            post(move || async move {
                let mut n = refreshes.lock().unwrap();
                *n += 1;
                tokens(&format!("jwt-{n}"))
            }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await });
    url
}

fn connector(module: &'static str, servers: &Arc<McpServers>) -> McpConnector {
    let tools = McpTools {
        actions: &[("expense", "record"), ("refund", "reject")],
        queries: &[],
    };
    McpConnector::new(module, tools, servers.clone())
}

#[test]
fn command_becomes_tool_call() {
    block_on(async {
        let valid = Valid::new(Mutex::new(Some("jwt-1".into())));
        let base = serve(valid.clone()).await;
        let config = SupabaseConfig {
            url: base.clone(),
            publishable_key: "sb_publishable_test".into(),
        };
        let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
        auth.login("wilson@example.com", "123456").await.unwrap();
        let apps = BTreeMap::from([
            ("app".to_string(), format!("{base}/app")),
            ("down".to_string(), format!("{base}/down")),
        ]);
        let servers = Arc::new(McpServers::new(apps, auth));
        let app = connector("app", &servers);

        let command = Command::new("app", "expense", json!({ "amount": 41000 }));
        let reply = app.execute(&command).await.unwrap();
        assert_eq!(
            reply,
            json!({
                "tool": "record",
                "arguments": { "amount": 41000 },
                "authorization": "Bearer jwt-1",
                "commandId": command.id,
            })
        );

        // The token stops working: one refresh, and the retry carries the new one.
        *valid.lock().unwrap() = Some("jwt-2".into());
        let reply = app.execute(&command).await.unwrap();
        assert_eq!(reply["authorization"], "Bearer jwt-2");

        // Still refused after refreshing: the person has to sign in again.
        *valid.lock().unwrap() = None;
        assert!(matches!(
            app.execute(&command).await,
            Err(PortError::SignInRequired(_))
        ));
        *valid.lock().unwrap() = Some("jwt-3".into());

        let refund = Command::new("app", "refund", json!({}));
        let refused = app.execute(&refund).await;
        assert!(matches!(refused, Err(PortError::Failed(m)) if m == "bad amount"));

        // Auth or the allow-list didn't answer: wait and retry, never sign out.
        let down = connector("down", &servers);
        assert!(matches!(
            down.execute(&command).await,
            Err(PortError::Unavailable(_))
        ));
    });
}
