//! RF-33: a read-only MCP of the meetings, served by Nexus on 127.0.0.1 only, so Claude and other
//! local clients can look meetings up. Every request needs `Authorization: Bearer <key>`, so another
//! program or Windows user on the PC can't read the transcripts (RNF-06). rmcp refuses a `Host` that
//! isn't loopback (DNS rebinding) and any request with an `Origin`, so a web page can't read it.
//! Nothing here writes.

use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Request, State};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, JsonObject,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
    ToolAnnotations,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{Value, json};
use uuid::Uuid;

use super::summary;
use crate::adapters::bearer;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, SecretStore};

/// `http://127.0.0.1:47615/mcp`, served by `adapters::mcp::local` with the reminders' tools (RF-62).
pub const PORT: u16 = 47615;

/// The meetings' read tools, also part of Nexus's local MCP (`adapters::mcp::local`).
#[derive(Clone)]
pub struct Archive {
    store: Arc<dyn MeetingStore>,
}

/// The key's entry in the credential store: the key of Nexus's whole local MCP, Meetings' and reminders'.
const KEY: &str = "meetings-mcp-key";

/// The key clients send, made the first time it is asked for and kept in the credential store.
pub fn key(secrets: &dyn SecretStore) -> Result<String, PortError> {
    // The settings page and the server may ask at once: only one of them makes it.
    static MAKING: Mutex<()> = Mutex::new(());
    let _making = MAKING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(key) = secrets.get(KEY)? {
        return Ok(key);
    }
    let key = bearer::new_key()?;
    secrets.set(KEY, &key)?;
    Ok(key)
}

/// `/mcp`, answering only requests with `key`.
pub fn router(store: Arc<dyn MeetingStore>, key: String) -> Router {
    archive(store).layer(middleware::from_fn_with_state(Arc::new(key), guard))
}

/// `/mcp` without the key: the bar's questions read it in process behind their own (`adapters::mcp::reads`, RF-05).
pub fn archive(store: Arc<dyn MeetingStore>) -> Router {
    let archive = Archive::new(store);
    let service = StreamableHttpService::new(
        move || Ok(archive.clone()),
        LocalSessionManager::default().into(),
        StreamableHttpServerConfig::default().enforce_origin_validation(),
    );
    Router::new().route_service("/mcp", service)
}

async fn guard(State(key): State<Arc<String>>, request: Request, next: Next) -> Response {
    match bearer::check(request.headers(), |sent| bearer::same(&key, sent)) {
        Ok(()) => next.run(request).await,
        Err(status) => status.into_response(),
    }
}

pub fn tools() -> Vec<Tool> {
    let schema = |properties: Value| -> JsonObject {
        let required: Vec<&String> = properties.as_object().unwrap().keys().collect();
        let schema = json!({ "type": "object", "properties": properties, "required": required });
        serde_json::from_value(schema).expect("an object")
    };
    let read_only = || ToolAnnotations::new().read_only(true);
    vec![
        Tool::new(
            "list_meetings",
            "Meetings, newest first: id, title, start, length, language, abstract, labels.",
            schema(json!({})),
        )
        .annotate(read_only()),
        Tool::new(
            "get_meeting",
            "One meeting: its summary, and its decisions, actions and open questions, each citing the turn it was said in.",
            schema(json!({ "id": { "type": "string", "description": "Meeting id from list_meetings." } })),
        )
        .annotate(read_only()),
        Tool::new(
            "get_transcript",
            "Full transcript of one meeting as numbered turns: `#ordinal [hh:mm:ss] speaker (start_ms-end_ms): text`; `ch1:speaker_0` is the user, (?) marks a turn maybe said in another meeting.",
            schema(json!({ "id": { "type": "string", "description": "Meeting id from list_meetings." } })),
        )
        .annotate(read_only()),
        Tool::new(
            "search_meetings",
            "Meetings whose transcript has every word of the query, with the matching turns.",
            schema(json!({ "query": { "type": "string", "minLength": 1 } })),
        )
        .annotate(read_only()),
    ]
}

impl Archive {
    pub fn new(store: Arc<dyn MeetingStore>) -> Self {
        Self { store }
    }

    pub fn call(&self, request: CallToolRequestParams) -> Result<CallToolResult, ErrorData> {
        let arguments = request.arguments.unwrap_or_default();
        let argument = |name: &str| {
            arguments
                .get(name)
                .and_then(Value::as_str)
                .unwrap_or_default()
        };
        let id = Uuid::parse_str(argument("id")).ok();
        let missing =
            || CallToolResult::error(vec![ContentBlock::text("No meeting with that id.")]);
        let failed = |e: crate::ports::PortError| {
            CallToolResult::error(vec![ContentBlock::text(e.to_string())])
        };
        let result = match request.name.as_ref() {
            "list_meetings" => match self.store.list() {
                Ok(meetings) => CallToolResult::structured(json!({ "meetings": meetings })),
                Err(e) => failed(e),
            },
            "get_meeting" => match id.map(|id| self.store.detail(id)).transpose() {
                Ok(Some(Some(meeting))) => CallToolResult::structured(json!(meeting)),
                Ok(_) => missing(),
                Err(e) => failed(e),
            },
            "get_transcript" => match id.map(|id| self.store.turns(id)).transpose() {
                Ok(Some(turns)) if !turns.is_empty() => {
                    CallToolResult::success(vec![ContentBlock::text(summary::render(&turns))])
                }
                Ok(_) => missing(),
                Err(e) => failed(e),
            },
            "search_meetings" => match self.store.search(argument("query")) {
                Ok(hits) => CallToolResult::structured(json!({ "hits": hits })),
                Err(e) => failed(e),
            },
            name => {
                return Err(ErrorData::invalid_params(
                    format!("unknown tool: {name}"),
                    None,
                ));
            }
        };
        Ok(result)
    }
}

impl ServerHandler for Archive {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_instructions("The user's recorded meetings, read-only.")
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        Ok(self.call(request)?.into())
    }
}
