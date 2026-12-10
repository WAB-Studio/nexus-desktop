use std::collections::BTreeMap;
use std::sync::Arc;

use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::adapters::deepgram;
use crate::adapters::windows::app_probe::WindowsAppProbe;
use crate::adapters::windows::audio_capture::{Microphone, WasapiCapture};
use crate::main_window;
use crate::modules::meetings::live::Caption;
use crate::modules::meetings::meter::{Level, OnLevel};
use crate::modules::meetings::model::Turn;
use crate::modules::meetings::overview::{self, Current, Past};
use crate::modules::meetings::runtime::{
    self, CaptionsState, LEVEL_CHANGED, MeetingsState, MeterState, Root,
};
use crate::modules::meetings::service::start::{self, Source};
use crate::modules::meetings::service::{Answer, MeetingError, Prompt};
use crate::modules::meetings::{corrections, edit};
use crate::ports::app_probe::AppProbe;
use crate::ports::audio::AudioCapture;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, SecretStore, Store};

#[tauri::command]
pub fn meeting_prompts(app: AppHandle) -> Vec<Prompt> {
    app.state::<MeetingsState>().lock().unwrap().prompts()
}

/// Async so closing the prompt window doesn't block the main thread (a Windows deadlock).
#[tauri::command]
pub async fn answer_meeting_prompt(
    app: AppHandle,
    id: Uuid,
    answer: Answer,
) -> Result<(), MeetingError> {
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .answer(id, answer)?;
    let _ = runtime::refresh(&app);
    Ok(())
}

/// The prompt window follows its content's height (RF-27: several prompts stack).
#[tauri::command]
pub async fn fit_meeting_prompt(app: AppHandle, height: f64) {
    if let Err(e) = runtime::fit_prompt(&app, height) {
        log::warn!("meeting prompt not resized: {e}");
    }
}

/// RF-31: the Discord server confirmed or corrected when the call ended.
#[tauri::command]
pub async fn answer_meeting_server(
    app: AppHandle,
    id: Uuid,
    server: String,
) -> Result<(), MeetingError> {
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .answer_server(id, &server)?;
    let _ = runtime::refresh(&app);
    Ok(())
}

/// RF-30: what the live view shows now.
#[tauri::command]
pub fn meeting_captions(captions: State<'_, CaptionsState>) -> Vec<Caption> {
    captions.lock().unwrap().clone()
}

/// The meetings followed now (asking, recording, processing, cut short); then `meetings-now-changed`.
#[tauri::command]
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

/// Async for the same reason as answering: it may close the prompt window.
#[tauri::command]
pub async fn stop_meeting(app: AppHandle, id: Uuid) -> Result<(), MeetingError> {
    app.state::<MeetingsState>().lock().unwrap().stop(id)?;
    let _ = runtime::refresh(&app);
    Ok(())
}

/// A meeting whose processing failed goes back to processing (with the others that failed).
#[tauri::command]
pub async fn retry_meeting(app: AppHandle, id: Uuid) -> Result<(), MeetingError> {
    app.state::<MeetingsState>().lock().unwrap().retry(id)?;
    let _ = runtime::refresh(&app);
    Ok(())
}

/// Deletes a past meeting, or one stuck in processing, with its folder; its Nodex note stays.
#[tauri::command]
pub async fn delete_meeting(app: AppHandle, id: Uuid) -> Result<(), MeetingError> {
    app.state::<MeetingsState>().lock().unwrap().delete(id)?;
    let _ = runtime::refresh(&app);
    Ok(())
}

/// The Deepgram key, kept only in the credential store (RNF-05); empty removes it.
#[tauri::command]
pub fn set_deepgram_key(
    secrets: State<'_, Arc<dyn SecretStore>>,
    key: String,
) -> Result<(), PortError> {
    match key.trim() {
        "" => secrets.delete(deepgram::KEY),
        key => secrets.set(deepgram::KEY, key),
    }
}

/// Every window whose app's audio can be recorded, for "The others".
#[tauri::command]
pub async fn meeting_sources() -> Result<Vec<Source>, PortError> {
    Ok(start::sources(
        &WindowsAppProbe.snapshot()?,
        std::process::id(),
    ))
}

/// The active microphones; async so COM runs off the main (STA) thread.
#[tauri::command]
pub async fn meeting_microphones() -> Result<Vec<Microphone>, PortError> {
    WasapiCapture::microphones()
}

/// RF-27: recording from the view's Start button; `mic` and `language` `None` are the defaults.
#[tauri::command]
pub async fn start_meeting(
    app: AppHandle,
    source: Source,
    mic: Option<String>,
    language: Option<String>,
) -> Result<Uuid, MeetingError> {
    let id = app
        .state::<MeetingsState>()
        .lock()
        .unwrap()
        .start(&source, mic, language)?;
    let _ = runtime::refresh(&app);
    Ok(id)
}

#[tauri::command]
pub async fn pause_meeting(app: AppHandle, id: Uuid, paused: bool) -> Result<(), MeetingError> {
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .pause(id, paused)?;
    let _ = runtime::refresh(&app);
    Ok(())
}

/// Measures `process_id`'s audio and the mic for the view's meters (`meeting-level` events) until
/// `stop_meeting_meter` or the main window closes.
#[tauri::command]
pub async fn meeting_meter(app: AppHandle, process_id: Option<u32>, mic: Option<String>) {
    let capture: Arc<dyn AudioCapture> = Arc::new(WasapiCapture);
    let handle = app.clone();
    let on_level: OnLevel = Arc::new(move |level: Level| {
        let _ = handle.emit(LEVEL_CHANGED, level);
        handle.get_webview_window(main_window::LABEL).is_some()
    });
    app.state::<MeterState>()
        .lock()
        .unwrap()
        .start(&capture, process_id, mic, on_level);
}

#[tauri::command]
pub fn stop_meeting_meter(meter: State<'_, MeterState>) {
    meter.lock().unwrap().stop();
}

#[tauri::command]
pub async fn rename_meeting(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    title: String,
) -> Result<(), PortError> {
    meetings.rename(id, &title)
}

/// The meeting's labels, as paths of the labels tree (`project/subproject`).
#[tauri::command]
pub async fn set_meeting_labels(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    labels: Vec<String>,
) -> Result<(), PortError> {
    meetings.set_labels(id, &labels)
}

/// "Who is who": a person's name per voice label (`ch0:speaker_1`).
#[tauri::command]
pub async fn set_meeting_voices(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    voices: BTreeMap<String, String>,
) -> Result<(), PortError> {
    meetings.set_voices(id, &voices)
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

/// Both channels mixed as one WAV, raw bytes; empty when its audio was deleted.
#[tauri::command]
pub async fn meeting_audio(root: State<'_, Root>, id: Uuid) -> Result<Response, MeetingError> {
    Ok(Response::new(edit::audio(&root.0, id)?.unwrap_or_default()))
}
