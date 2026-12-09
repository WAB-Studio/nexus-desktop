use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

/// What Claude proposes to do in a module: `module` + `action` form the typed name,
/// e.g. `homefund.expense`. The `id` travels to the app so an outbox retry never
/// duplicates anything.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Command {
    pub id: Uuid,
    pub module: String,
    pub action: String,
    pub payload: Value,
}

impl Command {
    pub fn new(module: impl Into<String>, action: impl Into<String>, payload: Value) -> Self {
        Self {
            id: Uuid::new_v4(),
            module: module.into(),
            action: action.into(),
            payload,
        }
    }
}

/// What is shown to confirm an already validated command: Enter saves it, Esc discards it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Card {
    pub command: Command,
    /// In the order of the action's schema; the UI translates each `name`.
    pub fields: Vec<CardField>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CardField {
    pub name: String,
    pub value: Value,
}
