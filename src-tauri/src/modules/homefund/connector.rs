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

impl HomeFundConnector {
    /// `create_person` takes no request id and HomeFund doesn't refuse a repeated name, so a retry whose first answer
    /// was lost would add the person twice. A person already there with this same debt is that first try, answered
    /// as done; with another debt, or none, it is someone else's row that only HomeFund can change.
    async fn person_there(&self, arguments: &Value) -> Result<Option<Value>, PortError> {
        let name = arguments["name"].as_str().unwrap_or_default().trim();
        let key = name.to_lowercase();
        let persons = self.0.query("list_persons", json!({})).await?;
        let same = |person: &&Value| {
            person["scope"] != "fund"
                && person["name"]
                    .as_str()
                    .is_some_and(|other| other.trim().to_lowercase() == key)
        };
        let Some(person) = persons.as_array().into_iter().flatten().find(same) else {
            return Ok(None);
        };
        if person["alreadyOwed"] == arguments["alreadyOwed"] {
            return Ok(Some(json!({ "labelId": person["id"] })));
        }
        Err(PortError::Refused {
            code: "homefund.errors.personExists",
            detail: format!("{name} is already a person in HomeFund"),
        })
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
        if command.action == "already_owed"
            && let Some(answer) = self.person_there(&command.payload).await?
        {
            return Ok(answer);
        }
        let answer = self.0.execute(&command).await?;
        // HomeFund's own sign that what was written likely breaks its money model (RF-11).
        // Only how many: their text can name accounts and amounts (RNF-11).
        if let Some(warnings) = answer.get("warnings").filter(|w| !w.is_null()) {
            let count = warnings.as_array().map_or(1, Vec::len);
            log::warn!(
                "homefund {} {}: {count} warning(s)",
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
