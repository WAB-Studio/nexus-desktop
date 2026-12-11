//! Nexus's local MCP for other programs on this PC (Claude Code, Claude Desktop): `http://127.0.0.1:47615/mcp`, with
//! the key kept in the credential store (`meetings::mcp::key`) as `Authorization: Bearer <key>`. It always serves the
//! reminders' tools (RF-62), and the meetings' read tools while Meetings is on (RF-33). rmcp refuses a `Host` that
//! isn't loopback, and `bearer::check` any request with an `Origin`, so a web page can't reach it.

use std::net::Ipv4Addr;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::{Request, State};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, ListToolsResult, PaginatedRequestParams,
    ServerCapabilities, ServerConfig,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, ServerHandler};
use tokio::net::TcpListener;

use crate::adapters::bearer;
use crate::modules::meetings::mcp::Archive;
use crate::modules::reminders::mcp::ReminderTools;

/// A port another program holds is tried again this often.
const RETRY: Duration = Duration::from_secs(60);

#[derive(Clone)]
pub struct LocalMcp {
    pub reminders: ReminderTools,
    pub meetings: Archive,
    /// Whether the Meetings module is on now.
    pub meetings_on: Arc<dyn Fn() -> bool + Send + Sync>,
}

/// `/mcp`, answering only requests with `key`.
pub fn router(server: LocalMcp, key: String) -> Router {
    let service = StreamableHttpService::new(
        move || Ok(server.clone()),
        LocalSessionManager::default().into(),
        StreamableHttpServerConfig::default().enforce_origin_validation(),
    );
    Router::new()
        .route_service("/mcp", service)
        .layer(middleware::from_fn_with_state(Arc::new(key), guard))
}

/// Serves for the app's life on `meetings::mcp::PORT`, trying again while another program holds it.
pub async fn serve(server: LocalMcp, key: String) {
    let port = crate::modules::meetings::mcp::PORT;
    loop {
        match TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await {
            Ok(listener) => {
                if let Err(e) = axum::serve(listener, router(server.clone(), key.clone())).await {
                    log::warn!("local MCP stopped: {e}");
                }
            }
            Err(e) => log::warn!("local MCP not served on port {port}: {e}"),
        }
        tokio::time::sleep(RETRY).await;
    }
}

async fn guard(State(key): State<Arc<String>>, request: Request, next: Next) -> Response {
    match bearer::check(request.headers(), |sent| bearer::same(&key, sent)) {
        Ok(()) => next.run(request).await,
        Err(status) => status.into_response(),
    }
}

impl ServerHandler for LocalMcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build()).with_instructions(
            "Nexus on the user's PC: set reminders that reach them as Windows notifications, and, while Meetings \
             is on, read their recorded meetings.",
        )
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let mut tools = self.reminders.tools();
        if (self.meetings_on)() {
            tools.extend(crate::modules::meetings::mcp::tools());
        }
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        if self.reminders.has(&request.name) {
            // The daily limit is per app, as each names itself when it connects.
            let caller = context
                .peer
                .peer_info()
                .map(|info| info.client_info.name.clone())
                .unwrap_or_default();
            return Ok(self.reminders.call(&request, &caller).into());
        }
        if !(self.meetings_on)() {
            return Err(ErrorData::invalid_params(
                format!("unknown tool: {} (Meetings is off)", request.name),
                None,
            ));
        }
        Ok(self.meetings.call(request)?.into())
    }
}
