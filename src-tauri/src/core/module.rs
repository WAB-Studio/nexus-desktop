use serde::{Deserialize, Serialize};
use serde_json::Value;

/// What each app declares to enter the registry.
#[derive(Debug, Clone)]
pub struct ModuleSpec {
    pub id: &'static str,
    pub actions: Vec<ActionSpec>,
    /// Rules passed to Claude (RF-41): the person's editable copy of `rules/<module>/`.
    pub rules: String,
    pub view: ModuleView,
    /// Meetings and studyAid start off until turned on in Settings.
    pub enabled_by_default: bool,
}

#[derive(Debug, Clone)]
pub struct ActionSpec {
    pub name: &'static str,
    /// JSON Schema of the payload; every command of this action is validated against it.
    pub schema: Value,
}

/// Declared in an action's schema as `"x-card"` on a property (RF-03); validation ignores it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FieldFormat {
    /// Integer cents: the card shows the amount in its currency and takes it back as a plain number.
    Money,
    /// An id picked from a list: `tool`, one of the module's read-only tools, returns an array of objects with
    /// `id` and the `label` property.
    Options { tool: String, label: String },
}

/// What the full window shows when the module is selected (RF-08).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ModuleView {
    Web { url: &'static str },
    Native,
}
