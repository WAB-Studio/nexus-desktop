use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

/// Lo que Claude propone hacer en un módulo: `module` + `action` forman el nombre tipado,
/// p. ej. `homefund.expense`. El `id` viaja hasta la app para que un reintento del outbox
/// no duplique nada.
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

/// Lo que se muestra para confirmar un comando ya validado: Enter lo guarda, Esc lo descarta.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Card {
    pub command: Command,
    /// En el orden del esquema de la acción; la interfaz traduce cada `name`.
    pub fields: Vec<CardField>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CardField {
    pub name: String,
    pub value: Value,
}
