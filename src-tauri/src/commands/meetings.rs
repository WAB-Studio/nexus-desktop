use std::collections::BTreeMap;
use std::sync::Arc;

use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::adapters::deepgram;
use crate::core::background::{BackgroundJobs, Job as BackgroundJob};
use crate::core::notices::Notices;
use crate::modules::meetings::directory;
use crate::modules::meetings::live::Caption;
use crate::modules::meetings::model::{self, Turn};
use crate::modules::meetings::overview::{self, Current, Past};
use crate::modules::meetings::runtime::{self, CaptionsState, MeetingsState, Root};
use crate::modules::meetings::service::{Answer, MeetingError, Prompt};
use crate::modules::meetings::{corrections, edit, notice, notification};
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, SecretStore, Store};
use crate::settings;

#[tauri::command(async)]
pub fn meeting_prompts(app: AppHandle) -> Vec<Prompt> {
    runtime::shown_prompts(&app)
}

/// Async so closing the prompt window doesn't block the main thread (a Windows deadlock).
#[tauri::command]
pub async fn answer_meeting_prompt(
    app: AppHandle,
    id: Uuid,
    answer: Answer,
) -> Result<(), MeetingError> {
    // RF-64: nothing records before the privacy policy is accepted; "Record" then counts as "Not now", and shows it.
    let answer = match answer {
        Answer::Record if !settings::consented(&app) => {
            crate::main_window::open(&app);
            Answer::NotNow
        }
        answer => answer,
    };
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .answer(id, answer)?;
    runtime::log_refresh(&app);
    Ok(())
}

/// The prompt window follows its content's height (RF-27: several prompts stack).
#[tauri::command]
pub async fn fit_meeting_prompt(app: AppHandle, height: f64) {
    if let Err(e) = notification::place(&app, height) {
        log::warn!("meeting prompt not resized: {e}");
    }
}

/// RF-30: what the live view shows now.
#[tauri::command(async)]
pub fn meeting_captions(captions: State<'_, CaptionsState>) -> Vec<Caption> {
    captions.lock().unwrap().clone()
}

/// The meetings followed now (asking, recording, processing, cut short); then `meetings-now-changed`.
#[tauri::command(async)]
pub fn meetings_now(app: AppHandle) -> Vec<Current> {
    runtime::current(&app)
}

/// Every meeting in the store, newest first, with its summary and its Nodex note, as corrected.
#[tauri::command]
pub async fn meetings_history(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    library: State<'_, Arc<dyn MeetingLibrary>>,
    store: State<'_, Arc<dyn Store>>,
) -> Result<Vec<Past>, PortError> {
    let sent = store.history().await?;
    let mut past = overview::history(meetings.inner().as_ref(), &sent)?;
    let all = library.corrections()?;
    for meeting in &mut past {
        corrections::correct_detail(&mut meeting.meeting, &all);
    }
    Ok(past)
}

/// The meeting's turns, as corrected; empty until it is transcribed, or once its transcript is deleted.
#[tauri::command]
pub async fn meeting_transcript(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    library: State<'_, Arc<dyn MeetingLibrary>>,
    id: Uuid,
) -> Result<Vec<Turn>, PortError> {
    let mut turns = meetings.turns(id)?;
    let labels = meetings.detail(id)?.map(|d| d.listed.labels);
    let chosen = corrections::for_meeting(&library.corrections()?, id, &labels.unwrap_or_default());
    corrections::correct_turns(&mut turns, &chosen);
    Ok(turns)
}

/// Async for the same reason as answering: it may close the prompt window. `false`: under 5 s, discarded instead
/// of kept.
#[tauri::command]
pub async fn stop_meeting(app: AppHandle, id: Uuid) -> Result<bool, MeetingError> {
    let kept = app.state::<MeetingsState>().lock().unwrap().stop(id)?;
    runtime::log_refresh(&app);
    Ok(kept)
}

/// A meeting whose processing failed goes back to processing (with the others that failed).
#[tauri::command]
pub async fn retry_meeting(app: AppHandle, id: Uuid) -> Result<(), MeetingError> {
    app.state::<MeetingsState>().lock().unwrap().retry(id)?;
    // A meeting that waits tries again now.
    if let Some(jobs) = app.try_state::<BackgroundJobs>() {
        jobs.retry_now(BackgroundJob::Meetings);
    }
    runtime::log_refresh(&app);
    Ok(())
}

/// Deletes a past meeting, or one stuck in processing, with its folder; its Nodex note stays.
#[tauri::command]
pub async fn delete_meeting(app: AppHandle, id: Uuid) -> Result<(), MeetingError> {
    app.state::<MeetingsState>().lock().unwrap().delete(id)?;
    runtime::log_refresh(&app);
    Ok(())
}

/// The Deepgram key, kept only in the credential store (RNF-05) and read back before it counts as saved. An empty
/// value is refused, never taken as "remove": only `remove_deepgram_key` deletes it. A saved key ends the "missing
/// key" condition, so a later missing key is notified again (RF-30).
#[tauri::command(async)]
pub fn set_deepgram_key(
    secrets: State<'_, Arc<dyn SecretStore>>,
    notices: State<'_, Notices>,
    key: String,
) -> Result<(), PortError> {
    let key = key.trim();
    if key.is_empty() {
        return Err(PortError::Failed(
            "an empty Deepgram key is not saved".into(),
        ));
    }
    secrets.set(deepgram::KEY, key)?;
    if deepgram::saved_key(secrets.inner().as_ref())?.as_deref() != Some(key) {
        return Err(PortError::Failed(
            "the Deepgram key was written but did not read back".into(),
        ));
    }
    log::info!("Deepgram key saved in the credential store");
    notices.resolved(notice::NO_KEY);
    Ok(())
}

/// Settings' Remove: the only way the Deepgram key is deleted.
#[tauri::command(async)]
pub fn remove_deepgram_key(secrets: State<'_, Arc<dyn SecretStore>>) -> Result<(), PortError> {
    secrets.delete(deepgram::KEY)?;
    log::info!("Deepgram key removed from the credential store");
    Ok(())
}

#[tauri::command]
pub async fn rename_meeting(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    title: String,
) -> Result<(), MeetingError> {
    known(meetings.inner().as_ref(), id)?;
    if title.trim().is_empty() {
        return Err(MeetingError::BlankTitle(id));
    }
    Ok(meetings.rename(id, &title)?)
}

/// A meeting deleted meanwhile (another window, the test MCP's reset) refuses the change instead of taking it
/// quietly into nowhere.
pub fn known(meetings: &dyn MeetingStore, id: Uuid) -> Result<(), MeetingError> {
    match meetings.exists(id)? {
        true => Ok(()),
        false => Err(MeetingError::Gone(id)),
    }
}

/// The meeting's labels, as paths of the labels tree (`project/subproject`).
#[tauri::command]
pub async fn set_meeting_labels(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    labels: Vec<String>,
) -> Result<(), MeetingError> {
    known(meetings.inner().as_ref(), id)?;
    Ok(meetings.set_labels(id, &labels)?)
}

/// "Who is who": a person's name per voice label (`ch0:speaker_1`).
#[tauri::command]
pub async fn set_meeting_voices(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    voices: BTreeMap<String, String>,
) -> Result<(), MeetingError> {
    known(meetings.inner().as_ref(), id)?;
    // The person's own name is chosen with "This is me" instead.
    if voices
        .iter()
        .any(|(voice, name)| voice != model::ME && directory::names_the_mic(name))
    {
        return Err(MeetingError::ReservedName(id));
    }
    Ok(meetings.set_voices(id, &voices)?)
}

#[tauri::command]
pub async fn delete_meeting_audio(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    root: State<'_, Root>,
    id: Uuid,
) -> Result<(), MeetingError> {
    edit::delete_audio(meetings.inner().as_ref(), &root.0, id)
}

#[tauri::command]
pub async fn delete_meeting_transcript(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    root: State<'_, Root>,
    id: Uuid,
) -> Result<(), MeetingError> {
    edit::delete_transcript(meetings.inner().as_ref(), &root.0, id)
}
