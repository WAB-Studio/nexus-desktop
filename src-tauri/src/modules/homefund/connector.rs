use std::sync::Arc;

use async_trait::async_trait;
use serde_json::{Value, json};

use super::{ID, TOOLS};
use crate::adapters::mcp::{McpConnector, McpServers};
use crate::core::command::Command;
use crate::ports::{ModuleConnector, PortError};

/// The generic MCP connector plus the two things HomeFund's tools require that the card shouldn't show.
pub struct HomeFundConnector(McpConnector);

impl HomeFundConnector {
    pub fn new(servers: Arc<McpServers>) -> Self {
        Self(McpConnector::new(ID, TOOLS, servers))
    }
}

/// `requestRef` is the command id, so an outbox retry never duplicates the movement; the tools also take the
/// account side an expense or income doesn't have, as an explicit `null`.
fn arguments(command: &Command) -> Value {
    let mut payload = command.payload.clone();
    let Some(fields) = payload.as_object_mut() else {
        return payload;
    };
    if matches!(
        command.action.as_str(),
        "expense" | "income" | "transfer" | "debt_payment"
    ) {
        fields.insert("requestRef".into(), json!(command.id));
    }
    if matches!(command.action.as_str(), "expense" | "income" | "reminder") {
        for side in ["fromAccountId", "toAccountId"] {
            fields.entry(side).or_insert(Value::Null);
        }
    }
    // The Inbox tools take batches; Nexus resolves one delivery per command.
    match command.action.as_str() {
        "accept_delivery" => json!({ "deliveries": [payload] }),
        "already_owed" => json!({
            "name": payload["name"],
            "alreadyOwed": {
                "cents": payload["amountCents"],
                "currency": payload["currency"],
                "since": payload["since"],
            },
        }),
        "reject_delivery" => json!({ "ids": [payload["id"]] }),
        _ => payload,
    }
}

#[async_trait]
impl ModuleConnector for HomeFundConnector {
    fn module(&self) -> &'static str {
        ID
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        let command = Command {
            payload: arguments(command),
            ..command.clone()
        };
        let answer = self.0.execute(&command).await?;
        // HomeFund's own sign that what was written likely breaks its money model (RF-11).
        if let Some(warnings) = answer.get("warnings").filter(|w| !w.is_null()) {
            log::warn!(
                "homefund {} {}: warnings {warnings}",
                command.action,
                command.id
            );
        }
        Ok(answer)
    }

    async fn query(&self, tool: &str, arguments: Value) -> Result<Value, PortError> {
        self.0.query(tool, arguments).await
    }
}
