use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::command::Command;
use super::registry::CommandError;

pub type Check = fn(&Command) -> Result<(), CommandError>;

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
    /// RNF-09: the module's own rules, run after the schema every time a card is built, so `confirm` runs it again.
    pub check: Option<Check>,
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
    /// A folder picked from the folders of `tool`'s index (Markdown, `- Name/` items nested by indentation).
    Folders { tool: String },
    /// Long text (a note's Markdown): several lines on the card.
    LongText,
    /// A `YYYY-MM-DD` day: a date picker on the card, so an impossible date can't be typed.
    Date,
    /// An RFC 3339 instant with its offset: the card says it as the person would ("hoy 15:40").
    DateTime,
    /// A password or a key (RNF-09): masked on the card until the person shows it.
    Secret,
    /// RF-70: a list of items each written on its own (several Nodex notes): each folded under its number and
    /// first text, with a ✕ to leave it out.
    Batch,
}

/// What the full window shows when the module is selected (RF-08).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ModuleView {
    Web {
        url: &'static str,
    },
    /// An app that runs on this PC (studyAid): started when its view opens, at an address known only then.
    Local,
    Native,
    /// A part of Nexus with bar actions but no view and no switch (Focus mode, RF-59): never listed.
    None,
}
