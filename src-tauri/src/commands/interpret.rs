use tauri::State;

use super::modules::Registry;
use crate::adapters::claude::ClaudeInterpreter;
use crate::core::command::Command;
use crate::core::propose::{BarReply, ProposeError, propose};

/// RF-02, RF-03, RF-04, RF-05. The bar shows that Claude is thinking until this returns (RNF-04).
#[tauri::command]
pub async fn interpret(
    interpreter: State<'_, ClaudeInterpreter>,
    registry: State<'_, Registry>,
    text: String,
    current: Option<Command>,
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
