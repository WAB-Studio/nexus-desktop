//! RF-33: a read-only MCP of the meetings, served by Nexus on 127.0.0.1 only, so Claude and other
//! local clients can look meetings up. rmcp refuses a `Host` that isn't loopback (DNS rebinding)
//! and any request with an `Origin`, so a web page can't read it. Nothing here writes.

use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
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
use tokio::net::TcpListener;
use uuid::Uuid;

use super::archive;

/// `http://127.0.0.1:47615/mcp`.
pub const PORT: u16 = 47615;

#[derive(Clone)]
struct Archive {
    root: Arc<PathBuf>,
}

/// Serves until Nexus closes; fails only if the port can't be taken.
pub async fn serve(root: PathBuf) -> std::io::Result<()> {
    let archive = Archive {
        root: Arc::new(root),
    };
    let service = StreamableHttpService::new(
        move || Ok(archive.clone()),
        LocalSessionManager::default().into(),
        StreamableHttpServerConfig::default().enforce_origin_validation(),
    );
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, PORT)).await?;
    axum::serve(listener, Router::new().route_service("/mcp", service)).await
}

fn tools() -> Vec<Tool> {
    let schema = |properties: Value| -> JsonObject {
        let required: Vec<&String> = properties.as_object().unwrap().keys().collect();
        let schema = json!({ "type": "object", "properties": properties, "required": required });
        serde_json::from_value(schema).expect("an object")
    };
    let read_only = || ToolAnnotations::new().read_only(true);
    vec![
        Tool::new(
            "list_meetings",
            "Processed meetings, newest first: id, app, times, title, summary, decisions, tasks, #tags.",
            schema(json!({})),
        )
        .annotate(read_only()),
        Tool::new(
            "get_transcript",
            "Full transcript of one meeting: `[hh:mm:ss] speaker: text`; `me` is the user, (?) marks a line maybe said in another meeting.",
            schema(json!({ "id": { "type": "string", "description": "Meeting id from list_meetings." } })),
        )
        .annotate(read_only()),
        Tool::new(
            "search_meetings",
            "Meetings whose title or transcript contains the text, ignoring case, with the matching lines.",
            schema(json!({ "query": { "type": "string", "minLength": 1 } })),
        )
        .annotate(read_only()),
    ]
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
        let arguments = request.arguments.unwrap_or_default();
        let argument = |name: &str| {
            arguments
                .get(name)
                .and_then(Value::as_str)
                .unwrap_or_default()
        };
        let result = match request.name.as_ref() {
            "list_meetings" => {
                CallToolResult::structured(json!({ "meetings": archive::list(&self.root) }))
            }
            "get_transcript" => match Uuid::parse_str(argument("id"))
                .ok()
                .and_then(|id| archive::transcript(&self.root, id))
            {
                Some(text) => CallToolResult::success(vec![ContentBlock::text(text)]),
                None => CallToolResult::error(vec![ContentBlock::text("No meeting with that id.")]),
            },
            "search_meetings" => CallToolResult::structured(
                json!({ "hits": archive::search(&self.root, argument("query")) }),
            ),
            name => {
                return Err(ErrorData::invalid_params(
                    format!("unknown tool: {name}"),
                    None,
                ));
            }
        };
        Ok(result.into())
    }
}
