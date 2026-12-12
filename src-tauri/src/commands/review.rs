use std::sync::Arc;

use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;

use super::modules::Registry;
use crate::adapters::claude::ClaudeInterpreter;
use crate::core::outbox::Outbox;
use crate::modules::homefund::review::{Review, ReviewView};
use crate::modules::homefund::runtime::INBOX_CHANGED;
use crate::modules::homefund::{HomeFundConnector, ID};
use crate::ports::PortError;

/// RF-61: the Inbox review of this session; a turn holds it, so messages never cross.
#[derive(Default)]
pub struct ReviewState(Mutex<Option<Review>>);

/// Opens the review, or resumes it: the first time it reads the Inbox and Claude proposes the batch.
#[tauri::command]
pub async fn review_open(
    state: State<'_, ReviewState>,
    registry: State<'_, Registry>,
    homefund: State<'_, Arc<HomeFundConnector>>,
    claude: State<'_, ClaudeInterpreter>,
    on_text: Channel<String>,
) -> Result<ReviewView, PortError> {
    let mut review = state.0.lock().await;
    if review.is_none() {
        let rules = registry
            .read()
            .unwrap()
            .enabled_module(ID)
            .map(|spec| spec.rules.clone())
            .map_err(|e| PortError::Failed(e.to_string()))?;
        *review = Some(Review::load(&**homefund.inner(), &rules).await?);
    }
    let review = review.as_mut().expect("loaded above");
    if review.unopened() {
        review.open(claude.inner(), &piece(&on_text)).await?;
    }
    Ok(review.view())
}

/// The user's message; a yes to the batch shown writes it.
#[tauri::command]
pub async fn review_send(
    app: AppHandle,
    state: State<'_, ReviewState>,
    claude: State<'_, ClaudeInterpreter>,
    outbox: State<'_, Arc<Outbox>>,
    text: String,
    on_text: Channel<String>,
) -> Result<ReviewView, PortError> {
    let mut review = state.0.lock().await;
    let review = review
        .as_mut()
        .ok_or_else(|| PortError::Failed("no review open".into()))?;
    let result = review
        .send(&text, claude.inner(), &outbox, &piece(&on_text))
        .await;
    inbox_changed(&app, review, result)
}

/// The panel's "Save all": the batch shown, as it is.
#[tauri::command]
pub async fn review_apply(
    app: AppHandle,
    state: State<'_, ReviewState>,
    claude: State<'_, ClaudeInterpreter>,
    outbox: State<'_, Arc<Outbox>>,
    on_text: Channel<String>,
) -> Result<ReviewView, PortError> {
    let mut review = state.0.lock().await;
    let review = review
        .as_mut()
        .ok_or_else(|| PortError::Failed("no review open".into()))?;
    let result = review
        .apply_all(claude.inner(), &outbox, &piece(&on_text))
        .await;
    inbox_changed(&app, review, result)
}

/// Whatever was written, the Inbox card and the sidebar's count read the Inbox again.
fn inbox_changed(
    app: &AppHandle,
    review: &Review,
    result: Result<(), PortError>,
) -> Result<ReviewView, PortError> {
    // An emit fails only while the app closes: nothing is left to tell.
    let _ = app.emit(INBOX_CHANGED, ());
    result.map(|()| review.view())
}

/// A panel closed meanwhile can't take the piece; it reads the whole review when it opens again.
fn piece(channel: &Channel<String>) -> impl Fn(&str) + Send + Sync + '_ {
    move |text: &str| {
        let _ = channel.send(text.to_string());
    }
}
