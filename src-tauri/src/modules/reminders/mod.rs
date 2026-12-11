//! Reminders and alarms (RF-62): «recuérdame en 20 min sacar la ropa» becomes a card, then a Windows notification at
//! that time. Nexus's own feature, with no app and no view: always on, never in the sidebar. Questions list them, and
//! other Claude apps on the PC set them through Nexus's local MCP.

pub mod connector;
pub mod mcp;
pub mod runtime;

use chrono::DateTime;
use serde_json::{Value, json};

use crate::core::command::Command;
use crate::core::module::{ActionSpec, ModuleSpec, ModuleView};
use crate::core::registry::CommandError;

pub const ID: &str = "reminders";
pub const CREATE: &str = "create_reminder";
pub const CANCEL: &str = "cancel_reminder";
/// The read-only tool questions and the cancel card's list use.
pub const LIST: &str = "list_reminders";

/// How to read times and words like «alarma», for Claude.
pub const DEFAULT_RULES: &str = include_str!("../../../../rules/reminders/rules.md");

/// A time this far in the past is refused: a card left open a little while still saves.
const PAST_GRACE_MS: i64 = 60_000;

pub fn spec(rules: String) -> ModuleSpec {
    ModuleSpec {
        id: ID,
        actions: vec![
            ActionSpec {
                name: CREATE,
                schema: create_schema(),
            },
            ActionSpec {
                name: CANCEL,
                schema: cancel_schema(),
            },
        ],
        rules,
        view: ModuleView::Hidden,
        enabled_by_default: true,
        check: Some(check),
    }
}

fn create_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "text": {
                "type": "string", "minLength": 1, "maxLength": 200,
                "description": "What to remind, short, as the person said it (sacar la ropa)."
            },
            "at": {
                "type": "string", "format": "date-time",
                "description": "When, RFC 3339 with the user's UTC offset (2026-12-11T15:40:00-05:00).",
                "x-card": { "kind": "dateTime" }
            },
            "alarm": {
                "type": "boolean",
                "description": "true when the user asks for an alarm (alarma, despiértame), false otherwise."
            }
        },
        "required": ["text", "at"],
        "additionalProperties": false
    })
}

fn cancel_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "id": {
                "type": "string", "format": "uuid",
                "description": "The reminder's id from list_reminders.",
                "x-card": { "kind": "options", "tool": LIST, "label": "text" }
            }
        },
        "required": ["id"],
        "additionalProperties": false
    })
}

/// `at` in Unix ms, if it is an RFC 3339 instant.
pub fn parse_at(at: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(at)
        .ok()
        .map(|at| at.timestamp_millis())
}

/// A reminder for a time already gone is a misheard phrase: the card says so instead of ringing at once.
fn check(command: &Command) -> Result<(), CommandError> {
    if command.action != CREATE {
        return Ok(());
    }
    let at = command.payload["at"].as_str().unwrap_or_default();
    let now = crate::core::reminders::ms(std::time::SystemTime::now());
    match parse_at(at) {
        Some(ms) if ms < now - PAST_GRACE_MS => Err(CommandError::Refused {
            code: "reminders.errors.past",
            detail: at.to_string(),
        }),
        _ => Ok(()),
    }
}
