//! RF-05: what Claude may read while it answers a question or looks ids up for a card. Nexus serves each module's
//! read-only tools on 127.0.0.1 (`/<module>/mcp`, with a key made at start), and Claude's sidecar talks only to it.
//! A tool is listed and run only if the module's connector declared it a query AND the app's own `tools/list` marks
//! it read-only, so a write can't be reached even if Claude asks for one. The calls go on to the apps signed with the
//! session, which never leaves the core; the meetings are local and are read in process.

use std::collections::BTreeMap;
use std::net::TcpListener as StdListener;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, JsonObject,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, ServerHandler};
use serde_json::Value;

use super::McpServers;
use super::pc::{self, PcServer};
use super::screen::{self, ScreenServer};
use crate::adapters::claude::McpServer;
use crate::modules::meetings;
use crate::modules::reminders::mcp::{self as reminders, ReminderTools};
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

pub struct Reads {
    servers: Arc<McpServers>,
    meetings: Option<Arc<dyn MeetingStore>>,
    /// RF-57: `capture_screen`, offered only while Settings allows it.
    screen: ScreenServer,
    /// RF-62: `list_reminders`.
    reminders: Option<ReminderTools>,
    /// RF-71 to RF-73: the PC and Nexus's own views, always offered.
    pc: Option<PcServer>,
    key: String,
    base: String,
    /// App address → the tools Claude may call there, so `tools/list` is read once per app.
    allowed: Mutex<BTreeMap<String, Vec<Tool>>>,
}

impl Reads {
    /// Takes a free port on 127.0.0.1 now; `serve` answers on it.
    pub fn new(
        servers: Arc<McpServers>,
        meetings: Option<Arc<dyn MeetingStore>>,
        screen: ScreenServer,
        reminders: Option<ReminderTools>,
        pc: Option<PcServer>,
    ) -> std::io::Result<(Arc<Self>, StdListener)> {
        let listener = StdListener::bind("127.0.0.1:0")?;
        listener.set_nonblocking(true)?;
        let reads = Self {
            servers,
            meetings,
            screen,
            reminders,
            pc,
            key: new_key()?,
            base: format!("http://{}", listener.local_addr()?),
            allowed: Mutex::default(),
        };
        Ok((Arc::new(reads), listener))
    }

    pub async fn serve(self: Arc<Self>, listener: StdListener) -> std::io::Result<()> {
        // `Host` must be loopback (DNS rebinding) and a web page's `Origin` is refused.
        let config = || StreamableHttpServerConfig::default().enforce_origin_validation();
        let mut router = Router::new();
        for module in self.servers.targets().into_keys() {
            let handler = ModuleReads {
                module: module.clone(),
                reads: self.clone(),
            };
            let service = StreamableHttpService::new(
                move || Ok(handler.clone()),
                LocalSessionManager::default().into(),
                config(),
            );
            router = router.route_service(&format!("/{module}/mcp"), service);
        }
        let screen = self.screen.clone();
        let service = StreamableHttpService::new(
            move || Ok(screen.clone()),
            LocalSessionManager::default().into(),
            config(),
        );
        router = router.route_service(&format!("/{}/mcp", screen::NAME), service);
        if let Some(tools) = self.reminders.clone() {
            let service = StreamableHttpService::new(
                move || Ok(tools.clone()),
                LocalSessionManager::default().into(),
                config(),
            );
            router = router.route_service(&format!("/{}/mcp", reminders::NAME), service);
        }
        if let Some(tools) = self.pc.clone() {
            let service = StreamableHttpService::new(
                move || Ok(tools.clone()),
                LocalSessionManager::default().into(),
                config(),
            );
            router = router.route_service(&format!("/{}/mcp", pc::NAME), service);
        }
        if let Some(store) = &self.meetings {
            router = router.nest(
                &format!("/{}", meetings::ID),
                meetings::mcp::archive(store.clone()),
            );
        }
        let router = router.layer(middleware::from_fn_with_state(self.clone(), guard));
        axum::serve(tokio::net::TcpListener::from_std(listener)?, router).await
    }

    /// The servers Claude gets: one per module `enabled` lets through that has something to read, plus the
    /// screen's when `screen` (RF-57) and the PC's (RF-71).
    pub fn for_claude(&self, enabled: impl Fn(&str) -> bool, screen: bool) -> Vec<McpServer> {
        let apps = self.servers.targets().into_keys();
        let apps = apps.filter(|module| !self.servers.queries(module).is_empty());
        let local = self.meetings.as_ref().map(|_| meetings::ID.to_string());
        let local = local
            .into_iter()
            .chain(self.reminders.as_ref().map(|_| reminders::NAME.to_string()));
        let screen = screen.then(|| screen::NAME.to_string());
        let pc = self.pc.as_ref().map(|_| pc::NAME.to_string());
        apps.chain(local)
            .filter(|module| enabled(module))
            .chain(screen)
            .chain(pc)
            .map(|module| McpServer {
                url: format!("{}/{module}/mcp", self.base),
                token: self.key.clone(),
                name: module,
            })
            .collect()
    }

    /// The tools of `module` Claude may call: declared as queries and read-only in the app's own list.
    pub async fn allowed(&self, module: &str) -> Result<Vec<Tool>, PortError> {
        let url = self.servers.app_url(module)?;
        if let Some(tools) = self.allowed.lock().unwrap().get(&url) {
            return Ok(tools.clone());
        }
        let queries = self.servers.queries(module);
        let tools: Vec<Tool> = (self.servers.tools(module).await?.into_iter())
            .filter(|tool| queries.contains(&tool.name.as_ref()))
            .filter(|tool| tool.annotations.as_ref().and_then(|a| a.read_only_hint) == Some(true))
            .collect();
        self.allowed.lock().unwrap().insert(url, tools.clone());
        Ok(tools)
    }

    /// Runs `tool` only if it is one of `allowed`; anything else is refused before it reaches the app.
    pub async fn call(
        &self,
        module: &str,
        tool: &str,
        arguments: JsonObject,
    ) -> Result<Value, PortError> {
        if !self.allowed(module).await?.iter().any(|t| t.name == tool) {
            return Err(PortError::Failed(format!(
                "{module}.{tool} is not a read-only tool: Nexus only reads while it answers"
            )));
        }
        self.servers
            .call(module, tool, Value::Object(arguments), None)
            .await
    }
}

#[derive(Clone)]
struct ModuleReads {
    module: String,
    reads: Arc<Reads>,
}

impl ServerHandler for ModuleReads {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        match self.reads.allowed(&self.module).await {
            Ok(tools) => Ok(ListToolsResult::with_all_items(tools)),
            Err(e) => Err(ErrorData::internal_error(e.to_string(), None)),
        }
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let arguments = request.arguments.unwrap_or_default();
        // What the app answered goes to Claude only, never to the log (RNF-11).
        Ok(match self
            .reads
            .call(&self.module, &request.name, arguments)
            .await
        {
            Ok(value) => CallToolResult::success(vec![ContentBlock::text(value.to_string())]),
            Err(e) => CallToolResult::error(vec![ContentBlock::text(e.to_string())]),
        }
        .into())
    }
}

/// Only the sidecar, which got the key, may read: not another program or Windows user on the PC.
async fn guard(State(reads): State<Arc<Reads>>, request: Request, next: Next) -> Response {
    let sent = request.headers().get(header::AUTHORIZATION);
    let sent = sent
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "));
    match sent {
        Some(sent) if same(sent, &reads.key) => next.run(request).await,
        _ => StatusCode::UNAUTHORIZED.into_response(),
    }
}

fn new_key() -> std::io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(std::io::Error::other)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Constant time, so the key can't be guessed one character at a time.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}
