//! The meeting detail's commands beyond renaming, labels and deleting (`meetings.rs`): archive, the
//! summaries, transcribing again and the action items.

use std::sync::Arc;

use tauri::{AppHandle, Manager, State};
use tokio::sync::RwLockReadGuard;
use uuid::Uuid;

use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::deepgram::Deepgram;
use crate::commands::meetings::known;
use crate::commands::modules::Registry;
use crate::core::background::BackgroundJobs;
use crate::core::outbox::Outbox;
use crate::modules::meetings::again;
use crate::modules::meetings::live::Trouble;
use crate::modules::meetings::model::ActionChange;
use crate::modules::meetings::renote::{self, NotePorts, Renoted};
use crate::modules::meetings::runtime::{self, Root};
use crate::modules::meetings::service::MeetingError;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, Store};

/// MT's Archive / Unarchive: an archived meeting leaves the list until the list shows the archived ones.
#[tauri::command]
pub async fn archive_meeting(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    archived: bool,
) -> Result<(), MeetingError> {
    known(meetings.inner().as_ref(), id)?;
    Ok(meetings.archive(id, archived)?)
}

/// An action item of the summary shown: open, done or dropped, whose it is and by when.
#[tauri::command]
pub async fn set_meeting_action(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    ordinal: u32,
    change: ActionChange,
) -> Result<(), MeetingError> {
    known(meetings.inner().as_ref(), id)?;
    Ok(meetings.set_action(id, ordinal, &change)?)
}

/// MT's "Summaries": shows an earlier summary; its Nodex note follows.
#[tauri::command]
pub async fn show_meeting_summary(
    app: AppHandle,
    id: Uuid,
    run: Uuid,
) -> Result<Renoted, PortError> {
    let _gate = gate(&app).await?;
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
    let _gate = gate(&app).await?;
    let store = app.state::<Arc<dyn MeetingStore>>();
    let claude = app.state::<ClaudeInterpreter>();
    if !again::summarise(id, store.inner().as_ref(), claude.inner()).await? {
        return Ok(None);
    }
    replace_note(&app, id).await.map(Some)
}

/// "Transcribe again": pays Deepgram again for the kept audio, after the person confirmed its estimate
/// (`meeting_cost`); refused while the meeting is recorded or processed, or during a test run. The new
/// transcript replaces the old one; the summary shown stays until "Summarise again". `Some`: why Deepgram
/// didn't transcribe it, as the meetings list says it; nothing changed.
#[tauri::command]
pub async fn transcribe_meeting_again(
    app: AppHandle,
    id: Uuid,
) -> Result<Option<Trouble>, PortError> {
    if runtime::current(&app).iter().any(|m| m.id == id) {
        return Err(PortError::Failed(format!(
            "meeting {id} is being processed"
        )));
    }
    let _gate = gate(&app).await?;
    let dir = app.state::<Root>().0.join(id.to_string());
    let store = app.state::<Arc<dyn MeetingStore>>();
    let deepgram = app.state::<Deepgram>();
    match again::transcribe(&dir, store.inner().as_ref(), deepgram.inner()).await {
        Ok(()) => Ok(None),
        Err(e) => match Trouble::of(&e) {
            Some(trouble) => {
                log::warn!("meeting {id}: not transcribed again: {e}");
                Ok(Some(trouble))
            }
            None => Err(e),
        },
    }
}

/// Held while Claude and Nodex work, as processing does; refused during a test run, when Nodex points to
/// its fake.
async fn gate(app: &AppHandle) -> Result<RwLockReadGuard<'_, bool>, PortError> {
    let gate = app.state::<BackgroundJobs>().inner().gate().await;
    if *gate {
        return Err(PortError::Unavailable(
            "sync is paused for a test run".into(),
        ));
    }
    Ok(gate)
}

/// The note as the meeting shows it now.
async fn replace_note(app: &AppHandle, id: Uuid) -> Result<Renoted, PortError> {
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
