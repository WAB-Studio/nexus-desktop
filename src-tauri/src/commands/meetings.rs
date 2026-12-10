use std::sync::Arc;

use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::adapters::deepgram;
use crate::adapters::windows::app_probe::WindowsAppProbe;
use crate::adapters::windows::audio_capture::{Microphone, WasapiCapture};
use crate::main_window;
use crate::modules::meetings::archive;
use crate::modules::meetings::edit::{self, Names};
use crate::modules::meetings::live::Caption;
use crate::modules::meetings::meter::{Level, OnLevel};
use crate::modules::meetings::overview::{self, Current, Past};
use crate::modules::meetings::runtime::{
    self, CaptionsState, LEVEL_CHANGED, MeetingsState, MeterState, Root,
};
use crate::modules::meetings::service::start::{self, Source};
use crate::modules::meetings::service::{Answer, MeetingError, Prompt};
use crate::ports::app_probe::AppProbe;
use crate::ports::audio::AudioCapture;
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

/// The processed meetings, newest first, with their Nodex note.
#[tauri::command]
pub async fn meetings_history(
    root: State<'_, Root>,
    store: State<'_, Arc<dyn Store>>,
) -> Result<Vec<Past>, PortError> {
    let sent = store.history().await?;
    Ok(overview::history(&root.0, &sent))
}

/// The local `transcript.md`; `None` until the meeting is processed.
#[tauri::command]
pub fn meeting_transcript(root: State<'_, Root>, id: Uuid) -> Option<String> {
    archive::transcript(&root.0, id)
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
    root: State<'_, Root>,
    id: Uuid,
    title: String,
) -> Result<(), MeetingError> {
    Ok(edit::rename(&root.0, id, &title)?)
}

/// The meeting's labels: nested #tags without `#`.
#[tauri::command]
pub async fn set_meeting_tags(
    root: State<'_, Root>,
    id: Uuid,
    tags: Vec<String>,
) -> Result<(), MeetingError> {
    Ok(edit::set_tags(&root.0, id, &tags)?)
}

/// "Who is who": a name per voice (`speaker N`, `me`).
#[tauri::command]
pub async fn set_meeting_names(
    root: State<'_, Root>,
    id: Uuid,
    names: Names,
) -> Result<(), MeetingError> {
    Ok(edit::set_names(&root.0, id, &names)?)
}

#[tauri::command]
pub async fn delete_meeting_audio(root: State<'_, Root>, id: Uuid) -> Result<(), MeetingError> {
    Ok(edit::delete_audio(&root.0, id)?)
}

#[tauri::command]
pub async fn delete_meeting_transcript(
    root: State<'_, Root>,
    id: Uuid,
) -> Result<(), MeetingError> {
    Ok(edit::delete_transcript(&root.0, id)?)
}

/// Both channels mixed as one WAV, raw bytes; empty when its audio was deleted.
#[tauri::command]
pub async fn meeting_audio(root: State<'_, Root>, id: Uuid) -> Result<Response, MeetingError> {
    Ok(Response::new(edit::audio(&root.0, id)?.unwrap_or_default()))
}
