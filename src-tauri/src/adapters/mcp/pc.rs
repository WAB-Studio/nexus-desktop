//! RF-71 to RF-73: what the bar's Claude does on the PC and in Nexus straight away, with no card: open things,
//! handle windows, media, the clipboard, and open a view of Nexus. Served beside the read tools under the same key.
//! Closing a window, power and typing are never here: they are the `pc` module's cards. Each call is logged by its
//! tool and outcome, never its arguments or result (RNF-11).

use std::sync::Arc;

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, JsonObject,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{Value, json};

use crate::ports::PortError;
use crate::ports::pc::{Computer, MediaKey, Opened, WindowAction};

/// The MCP server's name, as Claude sees it (`mcp__pc__open`).
pub const NAME: &str = "pc";

/// Opens a view of Nexus's window (`home`, `settings`, a module's id…), with a Nodex note's id for `nodex`.
pub type Navigate = Arc<dyn Fn(&str, Option<&str>) -> Result<(), PortError> + Send + Sync>;

#[derive(Clone)]
pub struct PcServer {
    /// The PC, or its fake while the test MCP is on: asked at each call.
    pub computer: Arc<dyn Fn() -> Arc<dyn Computer> + Send + Sync>,
    pub navigate: Navigate,
}

fn tools() -> Vec<Tool> {
    let tool = |name: &'static str, description: &'static str, schema: Value| {
        let schema: JsonObject = serde_json::from_value(schema).expect("an object");
        Tool::new(name, description, schema)
    };
    vec![
        tool(
            "open",
            "Opens a program or game by its name as in the Start menu (\"Spotify\", \"Discord\", \"Counter-Strike 2\"), \
             a folder (downloads, documents, desktop, pictures, music, videos, or a full path), a file by its full \
             path, or a web address starting with https://. Answers {opened} with the name opened, {candidates} \
             when several fit (ask the user which, then call again with the exact one), or {found: false}.",
            json!({ "type": "object", "properties": { "name": { "type": "string" } }, "required": ["name"] }),
        ),
        tool(
            "window",
            "Minimizes, maximizes, restores (brings back and in front) or moves to the other monitor a window: \
             `target` is the app's name or words of its title; left out, the window that was in front before the \
             bar opened. Closing a window is never this tool: it is the pc.close_window card.",
            json!({
                "type": "object",
                "properties": {
                    "action": { "enum": ["minimize", "maximize", "restore", "other_monitor"] },
                    "target": { "type": "string" }
                },
                "required": ["action"]
            }),
        ),
        tool(
            "media",
            "Media and sound: play_pause, next, previous (the player in use, as the keyboard's media keys), \
             volume_up, volume_down, mute (toggles the speakers), set_volume with `level` 0-100, mic_mute and \
             mic_unmute (the default microphone).",
            json!({
                "type": "object",
                "properties": {
                    "action": { "enum": ["play_pause", "next", "previous", "volume_up", "volume_down", "mute", "set_volume", "mic_mute", "mic_unmute"] },
                    "level": { "type": "integer", "minimum": 0, "maximum": 100 }
                },
                "required": ["action"]
            }),
        ),
        tool(
            "clipboard_read",
            "The text the user copied last (\"what I copied\", \"esto que copié\").",
            json!({ "type": "object", "properties": {} }),
        ),
        tool(
            "clipboard_write",
            "Puts text on the clipboard, for the user to paste (\"cópialo\", \"copy it\").",
            json!({ "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] }),
        ),
        tool(
            "nexus",
            "Opens a view in Nexus's window: home, inbox, history, sync, settings, or an app (meetings, homefund, \
             nodex, timelog, wordbook, studyaid). With `note`, a Nodex note's id (from search_notes), opens that \
             note in Nodex.",
            json!({
                "type": "object",
                "properties": { "view": { "type": "string" }, "note": { "type": "string" } },
                "required": ["view"]
            }),
        ),
    ]
}

impl PcServer {
    /// What a tool did, for Claude.
    pub fn run(&self, tool: &str, arguments: &Value) -> Result<Value, PortError> {
        let text = |name: &str| arguments[name].as_str().filter(|s| !s.trim().is_empty());
        let required = |name: &str| {
            text(name).ok_or_else(|| PortError::Failed(format!("`{name}` is required")))
        };
        let computer = (self.computer)();
        Ok(match tool {
            "open" => match computer.open(required("name")?)? {
                Opened::Opened(name) => json!({ "opened": name }),
                Opened::Candidates(names) => json!({ "candidates": names }),
                Opened::NotFound => json!({ "found": false }),
            },
            "window" => {
                let action: WindowAction = listed(arguments, "action")?;
                if action == WindowAction::Close {
                    return Err(PortError::Failed(
                        "closing a window is the pc.close_window card".into(),
                    ));
                }
                json!({ "window": computer.window(action, text("target"))? })
            }
            "media" => {
                match text("action").unwrap_or_default() {
                    "set_volume" => {
                        let level = arguments["level"].as_u64().ok_or_else(|| {
                            PortError::Failed("`level` is required for set_volume".into())
                        })?;
                        computer.set_volume(level.min(100) as u8)?
                    }
                    "mic_mute" => computer.mute_microphone(true)?,
                    "mic_unmute" => computer.mute_microphone(false)?,
                    _ => computer.media(listed::<MediaKey>(arguments, "action")?)?,
                }
                json!({ "done": true })
            }
            "clipboard_read" => json!({ "text": computer.clipboard()? }),
            "clipboard_write" => {
                computer.set_clipboard(required("text")?)?;
                json!({ "done": true })
            }
            "nexus" => {
                (self.navigate)(required("view")?, text("note"))?;
                json!({ "done": true })
            }
            tool => return Err(PortError::Failed(format!("no tool {tool}"))),
        })
    }
}

/// An argument that must be one of its schema's values.
fn listed<T: serde::de::DeserializeOwned>(arguments: &Value, name: &str) -> Result<T, PortError> {
    serde_json::from_value(arguments[name].clone())
        .map_err(|_| PortError::Failed(format!("`{name}` isn't one of the listed values")))
}

/// The log's word for an outcome: never the result itself.
fn outcome(result: &Result<Value, PortError>) -> String {
    match result {
        Ok(value) if value.get("candidates").is_some() => "candidates".into(),
        Ok(value) if value.get("found").is_some() => "not found".into(),
        Ok(_) => "done".into(),
        Err(e) => e.summary(),
    }
}

impl ServerHandler for PcServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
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
        let tool = request.name.to_string();
        let arguments = Value::Object(request.arguments.unwrap_or_default());
        let (this, name) = (self.clone(), tool.clone());
        // Windows calls block (COM, the Start menu's folders, PowerShell): off the server's threads.
        let result = tauri::async_runtime::spawn_blocking(move || this.run(&name, &arguments))
            .await
            .map_err(|e| ErrorData::internal_error(e.to_string(), None))?;
        log::info!("pc: {tool} {}", outcome(&result));
        Ok(match result {
            Ok(value) => CallToolResult::success(vec![ContentBlock::text(value.to_string())]),
            Err(e) => CallToolResult::error(vec![ContentBlock::text(e.to_string())]),
        }
        .into())
    }
}
