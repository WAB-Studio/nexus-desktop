//! RF-57: the `capture_screen` tool, served beside the read tools under the same key. It hands Claude the frame
//! grabbed when the bar opened, as an image in the tool's result, and tells the bar it was taken.

use std::sync::Arc;

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, JsonObject,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
    ToolAnnotations,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};

use crate::screen::HeldScreen;

/// The MCP server's name, as Claude sees it (`mcp__screen__capture_screen`).
pub const NAME: &str = "screen";
const TOOL: &str = "capture_screen";
const DESCRIPTION: &str = "The user's screen as it was when they opened Nexus's bar (the bar itself is not in it). \
Call it when the request needs to see what is on the screen: \"mira esto\", \"toma foto\", \"look at this\", \
\"what's on my screen\", or a reference to something only visible there. Use the image like one attached to the \
phrase. It can be taken once per request.";

#[derive(Clone)]
pub struct ScreenServer {
    pub held: Arc<HeldScreen>,
    /// Gets the base64 PNG once Claude took it.
    pub on_shared: Arc<dyn Fn(&str) + Send + Sync>,
}

impl ServerHandler for ScreenServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let schema: JsonObject =
            serde_json::from_str(r#"{"type":"object","properties":{}}"#).expect("a valid schema");
        let tool = Tool::new(TOOL, DESCRIPTION, schema)
            .with_annotations(ToolAnnotations::new().read_only(true));
        Ok(ListToolsResult::with_all_items(vec![tool]))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        if request.name != TOOL {
            return Err(ErrorData::invalid_params(
                format!("no tool {}", request.name),
                None,
            ));
        }
        // The image goes to Claude only, never to disk or the log (RNF-11).
        Ok(match self.held.share() {
            Ok(png) => {
                (self.on_shared)(&png);
                CallToolResult::success(vec![ContentBlock::image(png, "image/png")])
            }
            Err(e) => CallToolResult::error(vec![ContentBlock::text(e.to_string())]),
        }
        .into())
    }
}
