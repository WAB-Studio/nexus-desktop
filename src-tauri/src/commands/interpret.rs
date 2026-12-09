use std::sync::Arc;

use tauri::State;

use super::modules::Registry;
use crate::adapters::claude::ClaudeInterpreter;
use crate::core::command::Draft;
use crate::core::options::{FieldOption, field_options};
use crate::core::outbox::Outbox;
use crate::core::propose::{BarReply, ProposeError, propose};
use crate::ports::PortError;

/// RF-02, RF-03, RF-04, RF-05. The bar shows that Claude is thinking until this returns (RNF-04).
#[tauri::command]
pub async fn interpret(
    interpreter: State<'_, ClaudeInterpreter>,
    registry: State<'_, Registry>,
    text: String,
    current: Option<Draft>,
    module: Option<String>,
) -> Result<BarReply, ProposeError> {
    propose(
        &text,
        current,
        module.as_deref(),
        interpreter.inner(),
        &registry,
    )
    .await
}

/// RF-03: Tab on a card's id field lists what it can be changed to.
#[tauri::command]
pub async fn card_options(
    registry: State<'_, Registry>,
    outbox: State<'_, Arc<Outbox>>,
    module: String,
    action: String,
    field: String,
) -> Result<Vec<FieldOption>, PortError> {
    let connector = outbox
        .connector(&module)
        .ok_or_else(|| PortError::Unavailable(format!("no connector for {module}")))?;
    field_options(&registry, connector.as_ref(), &action, &field).await
}
