//! RF-62: a confirmed reminder card is saved here, on the PC; the command id is the reminder's, so a retry saves it
//! once.

use std::sync::Arc;

use async_trait::async_trait;
use serde_json::{Value, json};
use uuid::Uuid;

use super::{CANCEL, CREATE, ID, LIST, mcp, parse_at};
use crate::core::command::Command;
use crate::core::reminders::Reminders;
use crate::ports::reminders::Reminder;
use crate::ports::{ModuleConnector, PortError};

pub struct ReminderConnector(pub Arc<Reminders>);

#[async_trait]
impl ModuleConnector for ReminderConnector {
    fn module(&self) -> &'static str {
        ID
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        let payload = &command.payload;
        let text = |name: &str| payload[name].as_str().unwrap_or_default();
        match command.action.as_str() {
            CREATE => {
                let at_ms = parse_at(text("at"))
                    .ok_or_else(|| PortError::Failed("not an RFC 3339 time".into()))?;
                self.0.add(&Reminder {
                    id: command.id,
                    text: text("text").to_string(),
                    at_ms,
                    alarm: payload["alarm"].as_bool().unwrap_or(false),
                    from_claude: false,
                })?;
                Ok(json!({ "id": command.id }))
            }
            // Cancelling one already gone (a retry) is done too.
            CANCEL => {
                let id =
                    Uuid::parse_str(text("id")).map_err(|e| PortError::Failed(e.to_string()))?;
                self.0.cancel(id)?;
                Ok(json!({}))
            }
            action => Err(PortError::Failed(format!("{ID} has no action {action}"))),
        }
    }

    /// The cancel card's list: `{ id, text, at }` rows.
    async fn query(&self, tool: &str, _arguments: Value) -> Result<Value, PortError> {
        if tool != LIST {
            return Err(PortError::Failed(format!(
                "{ID} has no read-only tool {tool}"
            )));
        }
        mcp::listed(&self.0)
    }
}
