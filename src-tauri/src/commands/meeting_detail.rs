//! The meeting detail's commands beyond renaming, labels and deleting (`meetings.rs`): archive, the
//! summaries and the action items.

use std::sync::Arc;

use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::adapters::claude::ClaudeInterpreter;
use crate::commands::modules::Registry;
use crate::core::background::BackgroundJobs;
use crate::core::outbox::Outbox;
use crate::modules::meetings::again;
use crate::modules::meetings::model::ActionChange;
use crate::modules::meetings::renote::{self, NotePorts, Renoted};
use crate::modules::meetings::runtime::{self, Root};
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, Store};

/// MT's Archive / Unarchive: an archived meeting leaves the list until the list shows the archived ones.
#[tauri::command]
pub async fn archive_meeting(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    archived: bool,
) -> Result<(), PortError> {
    meetings.archive(id, archived)
}

/// An action item of the summary shown: open, done or dropped, whose it is and by when.
#[tauri::command]
pub async fn set_meeting_action(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    ordinal: u32,
    change: ActionChange,
) -> Result<(), PortError> {
    meetings.set_action(id, ordinal, &change)
}

/// MT's "Summaries": shows an earlier summary; its Nodex note follows.
#[tauri::command]
pub async fn show_meeting_summary(
    app: AppHandle,
    id: Uuid,
    run: Uuid,
) -> Result<Renoted, PortError> {
    app.state::<Arc<dyn MeetingStore>>().show_summary(id, run)?;
    replace_note(&app, id).await
}

/// MT's "Summarise again": a new summary from the transcript, shown over the earlier ones, while the person
/// waits; not while the meeting is still recorded or processed. The Nodex note follows; `None` when the new
/// summary was refused (the detail says why).
#[tauri::command]
pub async fn summarise_meeting_again(
    app: AppHandle,
    id: Uuid,
) -> Result<Option<Renoted>, PortError> {
    if runtime::current(&app).iter().any(|m| m.id == id) {
        return Err(PortError::Failed(format!(
            "meeting {id} is being processed"
        )));
    }
    paused(&app).await?;
    let store = app.state::<Arc<dyn MeetingStore>>();
    let claude = app.state::<ClaudeInterpreter>();
    if !again::summarise(id, store.inner().as_ref(), claude.inner()).await? {
        return Ok(None);
    }
    replace_note(&app, id).await.map(Some)
}

/// Not during a test run: Nodex then points to its fake.
async fn paused(app: &AppHandle) -> Result<(), PortError> {
    if *app.state::<BackgroundJobs>().gate().await {
        return Err(PortError::Unavailable(
            "sync is paused for a test run".into(),
        ));
    }
    Ok(())
}

/// The note as the meeting shows it now.
async fn replace_note(app: &AppHandle, id: Uuid) -> Result<Renoted, PortError> {
    // Held while the note goes, so a test run doesn't start meanwhile.
    let background = app.state::<BackgroundJobs>();
    let gate = background.gate().await;
    if *gate {
        return Err(PortError::Unavailable(
            "sync is paused for a test run".into(),
        ));
    }
    let sent = app.state::<Arc<dyn Store>>().history().await?;
    let store = app.state::<Arc<dyn MeetingStore>>();
    let outbox = app.state::<Arc<Outbox>>();
    let ports = NotePorts {
        store: store.inner().as_ref(),
        registry: app.state::<Registry>().inner(),
        outbox: outbox.as_ref(),
        sent: &sent,
    };
    renote::replace(&app.state::<Root>().0, id, &ports).await
}
