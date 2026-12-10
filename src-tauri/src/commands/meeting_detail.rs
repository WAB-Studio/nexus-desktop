//! The meeting detail's commands beyond renaming, labels and deleting (`meetings.rs`): archive, the
//! summaries, transcribing again and the action items.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};

use tauri::{AppHandle, Manager, State};
use tokio::sync::{Notify, RwLockReadGuard};
use uuid::Uuid;

use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::deepgram::Deepgram;
use crate::commands::meetings::known;
use crate::core::background::BackgroundJobs;
use crate::modules::meetings::live::Trouble;
use crate::modules::meetings::model::ActionChange;
use crate::modules::meetings::note_wait;
use crate::modules::meetings::renote::Renoted;
use crate::modules::meetings::runtime::{self, Root};
use crate::modules::meetings::service::MeetingError;
use crate::modules::meetings::{again, manifest};
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;
use crate::settings::SettingsState;
use crate::testing;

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
    let shown = async {
        let _gate = gate(&app, id).await?;
        app.state::<Arc<dyn MeetingStore>>().show_summary(id, run)?;
        note_wait::follow(&app, id).await
    };
    shown
        .await
        .inspect_err(|e| log::warn!("meeting {id}: summary {run} not shown: {e}"))
}

/// MT's "Summarise again": a new summary from the transcript, shown over the earlier ones, while the person
/// waits; not while the meeting is still recorded or processed. The Nodex note follows; `None` when the new
/// summary was refused (the detail says why).
#[tauri::command]
pub async fn summarise_meeting_again(
    app: AppHandle,
    id: Uuid,
) -> Result<Option<Renoted>, PortError> {
    let summarised = async {
        if runtime::current(&app).iter().any(|m| m.id == id) {
            return Err(PortError::Failed(format!(
                "meeting {id} is being processed"
            )));
        }
        let _gate = gate(&app, id).await?;
        let store = app.state::<Arc<dyn MeetingStore>>();
        let claude = app.state::<ClaudeInterpreter>();
        let suggest_labels = app.state::<SettingsState>().get().meetings.suggest_labels;
        let stop = Arc::new(Notify::new());
        stops().insert(id, stop.clone());
        // R5-26: Stop drops Claude's run before anything is saved; the summary shown stays.
        let summarised = tokio::select! {
            done = again::summarise(id, store.inner().as_ref(), claude.inner(), suggest_labels) => done,
            () = stop.notified() => Err(PortError::Failed(STOPPED.into())),
        };
        stops().remove(&id);
        if !summarised? {
            return Ok(None);
        }
        note_wait::follow(&app, id).await.map(Some)
    };
    summarised
        .await
        .inspect_err(|e| log::warn!("meeting {id}: not summarised again: {e}"))
}

/// What a stopped "Summarise again" answers; the UI that stopped it says nothing.
const STOPPED: &str = "stopped";

/// The "Summarise again" runs under way, each with what stops it.
fn stops() -> MutexGuard<'static, HashMap<Uuid, Arc<Notify>>> {
    static STOPS: LazyLock<Mutex<HashMap<Uuid, Arc<Notify>>>> = LazyLock::new(Default::default);
    STOPS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// MT's Stop beside a summary being made: the run is dropped and the summary shown stays.
#[tauri::command]
pub fn stop_meeting_summary(id: Uuid) {
    if let Some(stop) = stops().get(&id) {
        stop.notify_one();
    }
}

/// "Transcribe again": pays Deepgram again for the kept audio, after the person confirmed its estimate
/// (`meeting_cost`); refused while the meeting is recorded or processed, or during a test run that didn't record
/// it. The new transcript replaces the old one; the summary shown stays until "Summarise again". `Some`: why
/// Deepgram didn't transcribe it, as the meetings list says it; nothing changed.
#[tauri::command]
pub async fn transcribe_meeting_again(
    app: AppHandle,
    id: Uuid,
) -> Result<Option<Trouble>, PortError> {
    if runtime::current(&app).iter().any(|m| m.id == id) {
        log::warn!("meeting {id}: not transcribed again: it is being processed");
        return Err(PortError::Failed(format!(
            "meeting {id} is being processed"
        )));
    }
    let _gate = gate(&app, id)
        .await
        .inspect_err(|e| log::warn!("meeting {id}: not transcribed again: {e}"))?;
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
            None => {
                log::warn!("meeting {id}: not transcribed again: {e}");
                Err(e)
            }
        },
    }
}

/// Held while Claude and Nodex work, as processing does. During a test run, when Deepgram and Nodex point to their
/// fakes, only the run's own meetings go on (against the fakes, R3-05): a real one would send its note to the fake.
async fn gate(app: &AppHandle, id: Uuid) -> Result<RwLockReadGuard<'_, bool>, PortError> {
    let gate = app.state::<BackgroundJobs>().inner().gate().await;
    let dir = app.state::<Root>().0.join(id.to_string());
    if *gate && !manifest::read(&dir).is_ok_and(|m| testing::recorded(&m)) {
        return Err(PortError::Unavailable(
            "a test run is on: only its own meetings are worked on until it ends".into(),
        ));
    }
    Ok(gate)
}
