use std::sync::Arc;

use tauri::{App, AppHandle, Manager, State};

use super::modules::Registry;
use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::session::Session;
use crate::core::command::Draft;
use crate::core::options::{FieldOption, field_options};
use crate::core::outbox::Outbox;
use crate::core::propose::{BarReply, Exchange, ProposeError};
use crate::core::queue::{PhraseQueue, QueuedPhrase};
use crate::i18n::text;
use crate::ports::{Notification, Notifier, PortError, Store};
use crate::testing::TestMcp;

/// RF-02, RF-03, RF-04, RF-05, RF-38. The bar shows that Claude is thinking until this returns (RNF-04).
/// `previous`: the phrase and text answer just before, while the bar stayed open (RF-03).
#[tauri::command]
pub async fn interpret(
    interpreter: State<'_, ClaudeInterpreter>,
    registry: State<'_, Registry>,
    queue: State<'_, Arc<PhraseQueue>>,
    app: AppHandle,
    text: String,
    previous: Option<Exchange>,
    current: Option<Draft>,
    module: Option<String>,
) -> Result<BarReply, ProposeError> {
    // RNF-05: signed out, nothing is interpreted or queued; the bar says so and opens the sign-in.
    if !signed_in(&app.state::<Session>()) {
        return Err(ProposeError::SignInRequired);
    }
    let reply = queue
        .ask(
            &text,
            previous.as_ref(),
            current,
            module.as_deref(),
            interpreter.inner(),
            &registry,
        )
        .await;
    if let Ok(BarReply::Queued) = reply {
        app.state::<TestMcp>().notices.bar("queued");
    }
    reply
}

/// RF-38: the bar asks for this whenever it opens empty, and shows the card like a new one.
#[tauri::command]
pub async fn next_queued(
    queue: State<'_, Arc<PhraseQueue>>,
    session: State<'_, Session>,
) -> Result<Option<QueuedPhrase>, PortError> {
    if !signed_in(&session) {
        return Err(PortError::SignInRequired("signed out of Nexus".into()));
    }
    queue.next().await
}

/// An unreadable session counts as signed out.
fn signed_in(session: &Session) -> bool {
    session
        .supabase
        .status()
        .is_ok_and(|status| status.signed_in)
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
        && let Err(e) = notifier.notify(Notification {
            title: text("bar.queue.ready_title"),
            body: text("bar.queue.ready"),
            actions: Vec::new(),
        })
    {
        log::warn!("queue notification not shown: {e}");
    }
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
