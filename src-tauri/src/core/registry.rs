use jsonschema::Validator;
use serde::Serialize;

use super::command::{Card, CardField, Command};
use super::module::{ModuleSpec, ModuleView};

/// Errores que llegan a la interfaz como `{ code, detail }`; la interfaz traduce el `code`.
#[derive(Debug, PartialEq, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum CommandError {
    #[error("módulo desconocido: {0}")]
    UnknownModule(String),
    #[error("módulo apagado: {0}")]
    ModuleOff(String),
    #[error("acción desconocida: {0}")]
    UnknownAction(String),
    #[error("datos inválidos: {0}")]
    InvalidPayload(String),
}

/// Lo que la interfaz ve de cada módulo.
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
    /// Entra con `enabled_by_default`. Un esquema inválido o un id repetido es un error de programación:
    /// falla al arrancar, no con el usuario escribiendo.
    pub fn register(&mut self, spec: ModuleSpec) {
        assert!(self.find(spec.id).is_err(), "módulo repetido: {}", spec.id);
        let validators = spec
            .actions
            .iter()
            .map(|action| {
                jsonschema::validator_for(&action.schema).unwrap_or_else(|e| {
                    panic!("esquema inválido en {}.{}: {e}", spec.id, action.name)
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

    /// Los módulos encendidos: lo único que Claude puede elegir.
    pub fn enabled(&self) -> Vec<&ModuleSpec> {
        self.entries
            .iter()
            .filter(|e| e.enabled)
            .map(|e| &e.spec)
            .collect()
    }

    /// Valida el comando contra el esquema de su acción y arma la tarjeta.
    pub fn card(&self, command: Command) -> Result<Card, CommandError> {
        let entry = &self.entries[self.find(&command.module)?];
        if !entry.enabled {
            return Err(CommandError::ModuleOff(command.module));
        }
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
