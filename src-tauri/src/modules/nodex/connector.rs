use std::sync::Arc;

use async_trait::async_trait;
use serde_json::{Value, json};
use uuid::Uuid;

use super::{ID, TOOLS};
use crate::adapters::mcp::{McpConnector, McpServers};
use crate::core::command::Command;
use crate::ports::{ModuleConnector, PortError};

/// The generic MCP connector, plus the note a secret needs before it can be kept beside it.
pub struct NodexConnector(McpConnector);

impl NodexConnector {
    pub fn new(servers: Arc<McpServers>) -> Self {
        Self(McpConnector::new(ID, TOOLS, servers))
    }

    /// One confirmed card: a note that doesn't exist yet is created empty first, then the secret is saved. A retry
    /// finds the note made by the try before, so it is never created twice.
    async fn save_secret(&self, command: &Command) -> Result<Value, PortError> {
        let note = &command.payload["note"];
        match self.0.query("read_note", json!({ "note": note })).await {
            Ok(_) => {}
            // Nodex refused the read: no such note.
            Err(PortError::Failed(_)) => {
                let folder = command.payload.get("folder").cloned().unwrap_or(json!(""));
                let create = Command {
                    // Nodex answers each command id once and for one tool only: the note gets its own, the same on
                    // every retry.
                    id: Uuid::new_v5(&command.id, b"write_note"),
                    module: ID.into(),
                    action: "note".into(),
                    payload: json!({ "title": note, "folder": folder, "body": "" }),
                };
                self.0.execute(&create).await?;
            }
            // Unreachable: the save would be too.
            Err(e) => return Err(e),
        }
        let save = Command {
            payload: json!({
                "note": note,
                "label": command.payload["label"],
                "value": command.payload[super::SECRET_FIELD],
            }),
            ..command.clone()
        };
        self.0.execute(&save).await
    }
}

#[async_trait]
impl ModuleConnector for NodexConnector {
    fn module(&self) -> &'static str {
        ID
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        match command.action.as_str() {
            "save_secret" => self.save_secret(command).await,
            _ => self.0.execute(command).await,
        }
    }

    async fn query(&self, tool: &str, arguments: Value) -> Result<Value, PortError> {
        self.0.query(tool, arguments).await
    }

    fn parts(&self, command: &Command) -> Option<Vec<(String, Command)>> {
        super::parts(command)
    }

    fn secret_fields(&self, action: &str) -> &'static [&'static str] {
        match action {
            "save_secret" => &[super::SECRET_FIELD],
            _ => &[],
        }
    }
}
