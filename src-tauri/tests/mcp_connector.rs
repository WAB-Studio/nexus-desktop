//! A command reaches its app as an MCP tool call (bearer and command id included); a tool error is
//! `Failed` and an app that doesn't answer is `Unavailable` (queue). Against an in-process rmcp server.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};

use axum::http::request::Parts;
use nexus_lib::adapters::mcp::{Auth, McpConnector, McpServers, McpTools, ServerConfig};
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
use serde_json::json;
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

async fn serve_fake_app() -> String {
    let service = StreamableHttpService::new(
        || Ok(FakeApp),
        LocalSessionManager::default().into(),
        Default::default(),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/mcp", listener.local_addr().unwrap());
    let router = axum::Router::new().route_service("/mcp", service);
    tokio::spawn(async move { axum::serve(listener, router).await });
    url
}

fn connector(url: String) -> McpConnector {
    let config = ServerConfig {
        url,
        auth: Auth::Key,
    };
    let servers = McpServers::new(
        BTreeMap::from([("test".to_string(), config)]),
        Arc::new(FakeSecrets::default()),
    );
    servers.set_key("test", "tl_secret").unwrap();
    let tools = McpTools {
        actions: &[("expense", "record"), ("refund", "reject")],
        queries: &[],
    };
    McpConnector::new("test", tools, Arc::new(servers))
}

#[test]
fn command_becomes_tool_call() {
    block_on(async {
        let app = connector(serve_fake_app().await);

        let command = Command::new("test", "expense", json!({ "amount": 41000 }));
        let reply = app.execute(&command).await.unwrap();
        assert_eq!(
            reply,
            json!({
                "tool": "record",
                "arguments": { "amount": 41000 },
                "authorization": "Bearer tl_secret",
                "commandId": command.id,
            })
        );

        let refund = Command::new("test", "refund", json!({}));
        let refused = app.execute(&refund).await;
        assert!(matches!(refused, Err(PortError::Failed(m)) if m == "bad amount"));

        // Nothing listens on a port just released.
        let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let down = connector(format!("http://{}/mcp", closed.local_addr().unwrap()));
        drop(closed);
        assert!(matches!(
            down.execute(&command).await,
            Err(PortError::Unavailable(_))
        ));
    });
}
