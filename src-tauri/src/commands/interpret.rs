use std::sync::Arc;

use tauri::{App, AppHandle, Manager, State};

use super::modules::Registry;
use crate::adapters::claude::ClaudeInterpreter;
use crate::core::command::Command;
use crate::core::propose::{BarReply, ProposeError};
use crate::core::queue::{PhraseQueue, QueuedPhrase};
use crate::i18n::text;
use crate::ports::{Notifier, PortError, Store};

/// RF-02, RF-03, RF-04, RF-05, RF-38. The bar shows that Claude is thinking until this returns (RNF-04).
#[tauri::command]
pub async fn interpret(
    interpreter: State<'_, ClaudeInterpreter>,
    registry: State<'_, Registry>,
    queue: State<'_, Arc<PhraseQueue>>,
    text: String,
    current: Option<Command>,
    module: Option<String>,
) -> Result<BarReply, ProposeError> {
    queue
        .ask(
            &text,
            current,
            module.as_deref(),
            interpreter.inner(),
            &registry,
        )
        .await
}

/// RF-38: the bar asks for this whenever it opens empty, and shows the card like a new one.
#[tauri::command]
pub async fn next_queued(
    queue: State<'_, Arc<PhraseQueue>>,
) -> Result<Option<QueuedPhrase>, PortError> {
    queue.next().await
}

/// After the store and the interpreter: starts interpreting the queue whenever Claude is back.
pub fn setup(app: &App) {
    let queue = Arc::new(PhraseQueue::new(
        app.state::<Arc<dyn Store>>().inner().clone(),
    ));
    app.manage(queue.clone());
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let interpreter = app.state::<ClaudeInterpreter>();
        let registry = app.state::<Registry>();
        queue
            .run(interpreter.inner(), &registry, || ready(&app))
            .await;
    });
}

/// Cards from the queue wait in the bar; a notification says so, when there is a notifier.
fn ready(app: &AppHandle) {
    if let Some(notifier) = app.try_state::<Arc<dyn Notifier>>()
        && let Err(e) = notifier.notify(&text("bar.queue.ready_title"), &text("bar.queue.ready"))
    {
        log::warn!("queue notification not shown: {e}");
    }
}
