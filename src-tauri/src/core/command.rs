use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::module::FieldFormat;

/// What the card shows instead of a raw value (RF-03), keyed by JSON Pointer into the payload: an id's name
/// (`/fromAccountId` → `Bancolombia`) or an amount's ISO currency (`/amountCents` → `COP`). Display only: it is
/// never validated or sent (the history keeps it to show the command as its card did), and a wrong label can't
/// change what reaches the app.
pub type Labels = BTreeMap<String, String>;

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

/// A command with its labels: what the interpreter proposes and what a correction starts from.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Draft {
    pub command: Command,
    #[serde(default)]
    pub labels: Labels,
    /// Claude's doubts about a field ("no AMEX found"), by the same JSON Pointer: shown under the field, apart from
    /// its label, and never kept in the history.
    #[serde(default)]
    pub notes: Labels,
}

impl From<Command> for Draft {
    fn from(command: Command) -> Self {
        Self {
            command,
            labels: Labels::new(),
            notes: Labels::new(),
        }
    }
}

/// What is shown to confirm an already validated command: Enter saves it, Esc discards it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Card {
    pub command: Command,
    /// Only for paths that exist in the payload.
    pub labels: Labels,
    /// Claude's doubts, by path, for the paths that exist in the payload.
    pub notes: Labels,
    /// In the order of the action's schema; the UI translates each `name`.
    pub fields: Vec<CardField>,
    /// How a field shows and is edited, by property name at any depth (`amountCents` also inside `splits`).
    pub formats: BTreeMap<String, FieldFormat>,
    /// Required fields the phrase didn't give: on the card empty (`null`), to be filled before it can be saved.
    pub missing: Vec<String>,
    /// Amounts below or above their schema's range, by JSON Pointer: shown with the reason, never sent. The UI tells
    /// them from the values themselves.
    #[serde(skip)]
    pub out_of_range: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CardField {
    pub name: String,
    pub value: Value,
}
