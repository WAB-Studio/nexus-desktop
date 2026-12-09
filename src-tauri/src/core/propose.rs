use super::command::Card;
use super::registry::{CommandError, ModuleRegistry};
use crate::ports::{Interpreter, PortError};

#[derive(Debug, thiserror::Error)]
pub enum ProposeError {
    #[error(transparent)]
    Interpreter(#[from] PortError),
    #[error(transparent)]
    Invalid(#[from] CommandError),
}

/// RF-02: frase → comando tipado (Claude) → validación con el esquema → tarjeta.
pub async fn propose_card(
    text: &str,
    interpreter: &dyn Interpreter,
    registry: &ModuleRegistry,
) -> Result<Card, ProposeError> {
    let command = interpreter.interpret(text, &registry.enabled()).await?;
    Ok(registry.card(command)?)
}
