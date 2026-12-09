use jsonschema::Validator;
use serde::Serialize;

use super::command::{Card, CardField, Command};
use super::module::{ModuleSpec, ModuleView};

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
}

#[derive(Default)]
pub struct ModuleRegistry {
    entries: Vec<Entry>,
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
                jsonschema::validator_for(&action.schema).unwrap_or_else(|e| {
                    panic!("invalid schema in {}.{}: {e}", spec.id, action.name)
                })
            })
            .collect();
        self.entries.push(Entry {
            enabled: spec.enabled_by_default,
            spec,
            validators,
        });
    }

    pub fn set_enabled(&mut self, id: &str, enabled: bool) -> Result<(), CommandError> {
        let index = self.find(id)?;
        self.entries[index].enabled = enabled;
        Ok(())
    }

    pub fn list(&self) -> Vec<ModuleInfo> {
        self.entries
            .iter()
            .map(|e| ModuleInfo {
                id: e.spec.id,
                enabled: e.enabled,
                view: e.spec.view.clone(),
            })
            .collect()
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

    /// Validates the command against its action's schema and builds the card.
    pub fn card(&self, command: Command) -> Result<Card, CommandError> {
        self.enabled_module(&command.module)?;
        let entry = &self.entries[self.find(&command.module)?];
        let index = entry
            .spec
            .actions
            .iter()
            .position(|a| a.name == command.action)
            .ok_or_else(|| {
                CommandError::UnknownAction(format!("{}.{}", command.module, command.action))
            })?;
        entry.validators[index]
            .validate(&command.payload)
            .map_err(|e| CommandError::InvalidPayload(format!("{}: {e}", e.instance_path())))?;
        if let Some(check) = entry.spec.check {
            check(&command)?;
        }

        let properties = entry.spec.actions[index].schema["properties"].as_object();
        let fields = properties
            .into_iter()
            .flat_map(|p| p.keys())
            .filter_map(|name| {
                let value = command.payload.get(name)?.clone();
                Some(CardField {
                    name: name.clone(),
                    value,
                })
            })
            .collect();
        Ok(Card { command, fields })
    }

    fn find(&self, id: &str) -> Result<usize, CommandError> {
        self.entries
            .iter()
            .position(|e| e.spec.id == id)
            .ok_or_else(|| CommandError::UnknownModule(id.to_string()))
    }
}
