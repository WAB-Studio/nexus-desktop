use std::collections::BTreeMap;

use jsonschema::Validator;
use jsonschema::error::ValidationErrorKind;
use serde::Serialize;
use serde_json::Value;

use super::card_check::{self, AmountProblem, CardProblems, CardState};
use super::command::{Card, CardField, Draft, Labels};
use super::module::{FieldFormat, ModuleSpec, ModuleView};

/// Errors reach the UI as `{ code, detail }`; the UI translates the `code`.
#[derive(Debug, PartialEq, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum CommandError {
    #[error("unknown module: {0}")]
    UnknownModule(String),
    #[error("module is off: {0}")]
    ModuleOff(String),
    #[error("unknown action: {0}")]
    UnknownAction(String),
    #[error("invalid payload: {0}")]
    InvalidPayload(String),
    /// A module's `check` refused it; `code` is the i18n key of the text, e.g. `nodex.errors.secret`.
    #[serde(untagged)]
    #[error("refused: {code}: {detail}")]
    Refused { code: &'static str, detail: String },
}

/// What the UI sees of each module.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ModuleInfo {
    pub id: &'static str,
    pub enabled: bool,
    pub view: ModuleView,
}

struct Entry {
    spec: ModuleSpec,
    enabled: bool,
    validators: Vec<Validator>,
    formats: Vec<BTreeMap<String, FieldFormat>>,
}

#[derive(Default)]
pub struct ModuleRegistry {
    entries: Vec<Entry>,
    /// The person's sidebar order (RF-07); modules missing from it follow at the end, in registration order.
    order: Vec<String>,
}

impl ModuleRegistry {
    /// Starts as `enabled_by_default`. An invalid schema or a repeated id is a programming error:
    /// it fails at startup, not while the user is typing.
    pub fn register(&mut self, spec: ModuleSpec) {
        assert!(self.find(spec.id).is_err(), "duplicate module: {}", spec.id);
        let validators = spec
            .actions
            .iter()
            .map(|action| {
                // `format` is checked too: "2026-02-31" matches a date's pattern but isn't a day.
                jsonschema::options()
                    .should_validate_formats(true)
                    .build(&action.schema)
                    .unwrap_or_else(|e| {
                        panic!("invalid schema in {}.{}: {e}", spec.id, action.name)
                    })
            })
            .collect();
        let formats = spec
            .actions
            .iter()
            .map(|action| {
                let mut formats = BTreeMap::new();
                collect_formats(&action.schema, &mut formats);
                formats
            })
            .collect();
        self.entries.push(Entry {
            enabled: spec.enabled_by_default,
            spec,
            validators,
            formats,
        });
    }

    /// The person saved new rules for `id` (RF-41): the next phrase uses them.
    pub fn set_rules(&mut self, id: &str, rules: String) -> Result<(), CommandError> {
        let index = self.find(id)?;
        self.entries[index].spec.rules = rules;
        Ok(())
    }

    pub fn set_enabled(&mut self, id: &str, enabled: bool) -> Result<(), CommandError> {
        let index = self.find(id)?;
        self.entries[index].enabled = enabled;
        Ok(())
    }

    /// In the person's order. Only what the UI lists: Claude still sees the modules in registration order.
    pub fn list(&self) -> Vec<ModuleInfo> {
        let mut list: Vec<_> = self
            .entries
            .iter()
            .filter(|e| e.spec.view != ModuleView::Hidden)
            .map(|e| ModuleInfo {
                id: e.spec.id,
                enabled: e.enabled,
                view: e.spec.view.clone(),
            })
            .collect();
        // Stable: a new module, not in the saved order, goes to the end.
        list.sort_by_key(|m| {
            self.order
                .iter()
                .position(|id| id == m.id)
                .unwrap_or(usize::MAX)
        });
        list
    }

    /// Ids the registry doesn't know (a module removed since) are ignored. Empty: registration order.
    pub fn set_order(&mut self, order: Vec<String>) {
        self.order = order;
    }

    /// The enabled modules take `enabled`'s order; each disabled one keeps its slot. Returns the full new order.
    pub fn reorder_enabled(&mut self, enabled: &[String]) -> Result<Vec<String>, CommandError> {
        let list = self.list();
        let mut on: Vec<_> = list.iter().filter(|m| m.enabled).map(|m| m.id).collect();
        let mut given: Vec<_> = enabled.iter().map(String::as_str).collect();
        on.sort_unstable();
        given.sort_unstable();
        if on != given {
            return Err(CommandError::InvalidPayload(format!(
                "not the enabled modules: {enabled:?}"
            )));
        }
        let mut moved = enabled.iter();
        let order: Vec<String> = list
            .iter()
            .map(|m| match m.enabled {
                true => moved.next().expect("same count").clone(),
                false => m.id.to_string(),
            })
            .collect();
        self.order = order.clone();
        Ok(order)
    }

    /// The enabled modules: the only ones Claude can choose.
    pub fn enabled(&self) -> Vec<&ModuleSpec> {
        self.entries
            .iter()
            .filter(|e| e.enabled)
            .map(|e| &e.spec)
            .collect()
    }

    /// One module, if it exists and is on.
    pub fn enabled_module(&self, id: &str) -> Result<&ModuleSpec, CommandError> {
        let entry = &self.entries[self.find(id)?];
        if !entry.enabled {
            return Err(CommandError::ModuleOff(id.to_string()));
        }
        Ok(&entry.spec)
    }

    /// Validates the command against its action's schema and builds the card. Labels for paths the payload
    /// doesn't have are dropped. A required top-level field the phrase didn't give (an amount) is not an error:
    /// it shows empty on the card and is listed in `missing`, so the person fills it in; `confirm` refuses the
    /// command until then. An amount out of range (0, or past the cap) stays on the card, listed in `out_of_range`, so
    /// the card says why instead of the phrase's amount vanishing; `confirm` refuses it too.
    pub fn card(&self, draft: Draft) -> Result<Card, CommandError> {
        let Draft {
            command,
            mut labels,
            mut notes,
        } = draft;
        let (entry, index) = self.action(&command.module, &command.action)?;
        let formats = &entry.formats[index];
        let mut missing = Vec::new();
        let mut out_of_range = Vec::new();
        for e in entry.validators[index].iter_errors(&command.payload) {
            match e.kind() {
                // Only the action's own `required`: a `dependentRequired` (a sentence without its translation)
                // stays an error.
                ValidationErrorKind::Required { property }
                    if e.schema_path().to_string() == "/required" =>
                {
                    missing.extend(property.as_str().map(str::to_string));
                }
                ValidationErrorKind::Minimum { .. } | ValidationErrorKind::Maximum { .. }
                    if is_money(formats, &e.instance_path().to_string()) =>
                {
                    out_of_range.push(e.instance_path().to_string());
                }
                // Masked: the message would quote the value (a note's text, an amount, a secret), and it is logged.
                _ => {
                    return Err(CommandError::InvalidPayload(format!(
                        "{}: {}",
                        e.instance_path(),
                        e.masked()
                    )));
                }
            }
        }
        if let Some(check) = entry.spec.check {
            check(&command)?;
        }

        let properties = entry.spec.actions[index].schema["properties"].as_object();
        let fields = properties
            .into_iter()
            .flatten()
            .filter(|(_, schema)| schema["x-hidden"] != true)
            .map(|(name, _)| name)
            .filter_map(|name| {
                let value = match command.payload.get(name) {
                    Some(value) => value.clone(),
                    None if missing.contains(name) => Value::Null,
                    None => return None,
                };
                Some(CardField {
                    name: name.clone(),
                    value,
                })
            })
            .collect();
        labels.retain(|path, _| command.payload.pointer(path).is_some());
        notes.retain(|path, _| command.payload.pointer(path).is_some());
        split_notes(&mut labels, &mut notes);
        currencies_only(&mut labels, &entry.formats[index]);
        Ok(Card {
            command,
            labels,
            notes,
            fields,
            formats: formats.clone(),
            missing,
            out_of_range,
        })
    }

    /// How a field of an action shows on the card, if its schema declares it.
    pub fn format(
        &self,
        module: &str,
        action: &str,
        field: &str,
    ) -> Result<Option<&FieldFormat>, CommandError> {
        let (entry, index) = self.action(module, action)?;
        Ok(entry.formats[index].get(field))
    }

    /// The JSON Schema of an action's payload.
    pub fn schema(&self, module: &str, action: &str) -> Result<&Value, CommandError> {
        let (entry, index) = self.action(module, action)?;
        Ok(&entry.spec.actions[index].schema)
    }

    /// What keeps the card, as the person left it, from being saved; the amounts' range is the action's schema.
    pub fn problems(&self, card: &CardState) -> Result<CardProblems, CommandError> {
        let (entry, index) = self.action(&card.command.module, &card.command.action)?;
        let formats = &entry.formats[index];
        let mut range = BTreeMap::new();
        for e in entry.validators[index].iter_errors(&card.command.payload) {
            let problem = match e.kind() {
                ValidationErrorKind::Minimum { .. } => AmountProblem::Amount,
                ValidationErrorKind::Maximum { limit } => AmountProblem::AmountTooLarge {
                    max: limit.as_i64().unwrap_or(i64::MAX),
                },
                _ => continue,
            };
            let path = e.instance_path().to_string();
            if is_money(formats, &path) {
                range.insert(path, problem);
            }
        }
        Ok(card_check::problems(card, formats, range))
    }

    fn action(&self, module: &str, action: &str) -> Result<(&Entry, usize), CommandError> {
        self.enabled_module(module)?;
        let entry = &self.entries[self.find(module)?];
        let index = entry
            .spec
            .actions
            .iter()
            .position(|a| a.name == action)
            .ok_or_else(|| CommandError::UnknownAction(format!("{module}.{action}")))?;
        Ok((entry, index))
    }

    fn find(&self, id: &str) -> Result<usize, CommandError> {
        self.entries
            .iter()
            .position(|e| e.spec.id == id)
            .ok_or_else(|| CommandError::UnknownModule(id.to_string()))
    }
}

/// A rules file written before notes existed has Claude put its doubt in the label ("Test card (no AMEX found)"):
/// the trailing parenthesis moves to the field's note, so lists and the history show only the name.
fn split_notes(labels: &mut Labels, notes: &mut Labels) {
    for (path, label) in labels.iter_mut() {
        let Some(open) = label.rfind(" (") else {
            continue;
        };
        if !label.ends_with(')') || notes.contains_key(path) {
            continue;
        }
        let note = label[open + 2..label.len() - 1].to_string();
        label.truncate(open);
        notes.insert(path.clone(), note);
    }
}

/// Whether the value at `path` (a JSON Pointer) is an amount: its property is declared as money.
fn is_money(formats: &BTreeMap<String, FieldFormat>, path: &str) -> bool {
    path.rsplit('/')
        .next()
        .is_some_and(|name| formats.get(name) == Some(&FieldFormat::Money))
}

/// An amount's label is its ISO currency and nothing else: one written as "200000 COP" would show a stale amount
/// in the History once the person edits the field, so only the code is kept (or nothing, if there is none).
fn currencies_only(labels: &mut Labels, formats: &BTreeMap<String, FieldFormat>) {
    labels.retain(|path, label| {
        let name = path.rsplit('/').next().unwrap_or_default();
        if formats.get(name) != Some(&FieldFormat::Money) {
            return true;
        }
        let code = label
            .split(|c: char| !c.is_ascii_alphabetic())
            .find(|word| word.len() == 3 && word.chars().all(|c| c.is_ascii_uppercase()))
            .map(str::to_string);
        match code {
            Some(code) => {
                *label = code;
                true
            }
            None => false,
        }
    });
}

/// Every `"x-card"` under `properties`, also inside array items. A malformed one fails at startup.
fn collect_formats(schema: &Value, formats: &mut BTreeMap<String, FieldFormat>) {
    for (name, property) in schema["properties"].as_object().into_iter().flatten() {
        if let Some(format) = property.get("x-card") {
            let format = serde_json::from_value(format.clone())
                .unwrap_or_else(|e| panic!("invalid x-card on {name}: {e}"));
            formats.insert(name.clone(), format);
        }
        collect_formats(property, formats);
        collect_formats(&property["items"], formats);
    }
}
