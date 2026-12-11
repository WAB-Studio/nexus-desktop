//! RF-62: the reminders as MCP tools. The bar's questions get `list_reminders` only (read-only, RF-05); other Claude
//! apps on the PC (Claude Code, Claude Desktop) also get `create_reminder` and `cancel_reminder` on Nexus's local MCP
//! (`adapters::mcp::local`), so «at 11:10 check whether the release finished» reaches the person as a notification.

use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Local};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, JsonObject,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
    ToolAnnotations,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{Value, json};
use uuid::Uuid;

use super::{CANCEL, CREATE, LIST, parse_at};
use crate::core::reminders::Reminders;
use crate::ports::PortError;
use crate::ports::reminders::Reminder;

/// The MCP server's name for the bar's Claude (`mcp__reminders__list_reminders`).
pub const NAME: &str = super::ID;
/// The longest `text` another app may show.
const MAX_TEXT: usize = 200;

#[derive(Clone)]
pub struct ReminderTools {
    reminders: Arc<Reminders>,
    /// Create and cancel too: only on the local MCP, never for the bar's questions.
    writes: bool,
}

impl ReminderTools {
    pub fn read_only(reminders: Arc<Reminders>) -> Self {
        Self {
            reminders,
            writes: false,
        }
    }

    pub fn for_claude_apps(reminders: Arc<Reminders>) -> Self {
        Self {
            reminders,
            writes: true,
        }
    }

    pub fn tools(&self) -> Vec<Tool> {
        let schema =
            |schema: Value| -> JsonObject { serde_json::from_value(schema).expect("an object") };
        let list = Tool::new(
            LIST,
            "The user's reminders and alarms still to ring, soonest first: id, text, at (local time with offset), \
             alarm, fromClaude.",
            schema(json!({ "type": "object", "properties": {} })),
        )
        .annotate(ToolAnnotations::new().read_only(true));
        if !self.writes {
            return vec![list];
        }
        let create = Tool::new(
            CREATE,
            "Shows the user a Windows notification at a time, with Snooze and Done, even if they are away from this \
             chat. The text is shown to the user exactly as given: write it for them, short, in their language. Give \
             `at` (ISO 8601 with offset) or `in_minutes`. At most 20 a day per app.",
            schema(json!({
                "type": "object",
                "properties": {
                    "text": { "type": "string", "minLength": 1, "maxLength": MAX_TEXT },
                    "at": { "type": "string", "description": "ISO 8601 with offset: 2026-12-11T11:10:00-05:00." },
                    "in_minutes": { "type": "integer", "minimum": 1, "maximum": 10080 }
                },
                "required": ["text"]
            })),
        );
        let cancel = Tool::new(
            CANCEL,
            "Cancels a reminder set from Claude, by its id from create_reminder or list_reminders.",
            schema(json!({
                "type": "object",
                "properties": { "id": { "type": "string" } },
                "required": ["id"]
            })),
        );
        vec![list, create, cancel]
    }

    pub fn has(&self, name: &str) -> bool {
        self.tools().iter().any(|tool| tool.name == name)
    }

    /// `caller`: the MCP client's name, whose daily limit a new reminder counts against.
    pub fn call(&self, request: &CallToolRequestParams, caller: &str) -> CallToolResult {
        let arguments = request.arguments.clone().unwrap_or_default();
        let result = match request.name.as_ref() {
            LIST => listed(&self.reminders).map(|list| json!({ "reminders": list })),
            CREATE if self.writes => return self.create(&arguments, caller),
            CANCEL if self.writes => return self.cancel(&arguments),
            name => return refused(format!("no tool {name}")),
        };
        match result {
            Ok(value) => CallToolResult::structured(value),
            Err(e) => refused(e.to_string()),
        }
    }

    fn create(&self, arguments: &JsonObject, caller: &str) -> CallToolResult {
        let text = arguments
            .get("text")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim();
        if text.is_empty() || text.chars().count() > MAX_TEXT {
            return refused(format!("text must be 1 to {MAX_TEXT} characters"));
        }
        let now = self.reminders.now_ms();
        let at_ms = match (
            arguments.get("at").and_then(Value::as_str),
            arguments.get("in_minutes").and_then(Value::as_u64),
        ) {
            (Some(at), _) => match parse_at(at) {
                Some(at_ms) => at_ms,
                None => return refused("at must be ISO 8601 with its offset".into()),
            },
            (None, Some(minutes)) if (1..=10_080).contains(&minutes) => {
                now + Duration::from_secs(minutes * 60).as_millis() as i64
            }
            _ => return refused("give at or in_minutes (1 to 10080)".into()),
        };
        if at_ms < now {
            return refused("that time already passed".into());
        }
        let reminder = Reminder {
            id: Uuid::new_v4(),
            text: text.to_string(),
            at_ms,
            alarm: false,
            from_claude: true,
        };
        match self.reminders.add_from_claude(caller, &reminder) {
            Ok(Ok(())) => {
                CallToolResult::structured(json!({ "id": reminder.id, "at": local(at_ms) }))
            }
            Ok(Err(limit)) => refused(limit.to_string()),
            Err(e) => refused(e.to_string()),
        }
    }

    fn cancel(&self, arguments: &JsonObject) -> CallToolResult {
        let id = arguments
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let Ok(id) = Uuid::parse_str(id) else {
            return refused("no reminder with that id".into());
        };
        // Only what Claude set: the person's own reminders are theirs to cancel.
        let ours = self
            .reminders
            .upcoming()
            .map(|list| list.iter().any(|r| r.id == id && r.from_claude));
        match ours {
            Ok(true) => match self.reminders.cancel(id) {
                Ok(()) => CallToolResult::structured(json!({ "cancelled": id })),
                Err(e) => refused(e.to_string()),
            },
            Ok(false) => refused("no reminder set from Claude with that id".into()),
            Err(e) => refused(e.to_string()),
        }
    }
}

/// Upcoming reminders as `{ id, text, at, alarm, fromClaude }` rows.
pub fn listed(reminders: &Reminders) -> Result<Value, PortError> {
    let rows: Vec<Value> = reminders
        .upcoming()?
        .into_iter()
        .map(|r| json!({ "id": r.id, "text": r.text, "at": local(r.at_ms), "alarm": r.alarm, "fromClaude": r.from_claude }))
        .collect();
    Ok(Value::Array(rows))
}

fn local(at_ms: i64) -> String {
    DateTime::from_timestamp_millis(at_ms)
        .unwrap_or_default()
        .with_timezone(&Local)
        .to_rfc3339()
}

fn refused(message: String) -> CallToolResult {
    CallToolResult::error(vec![ContentBlock::text(message)])
}

/// The bar's Claude reads them here (`adapters::mcp::reads`).
impl ServerHandler for ReminderTools {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(self.tools()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        Ok(self.call(&request, "nexus").into())
    }
}
