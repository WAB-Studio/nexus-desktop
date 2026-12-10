//! The "Record a meeting" card (RF-27, RF-28): what can be recorded, the choices remembered for next time,
//! the meters before recording, and starting and pausing a recording.

use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::adapters::windows::app_probe::WindowsAppProbe;
use crate::adapters::windows::audio_capture::{Microphone, WasapiCapture};
use crate::main_window;
use crate::modules::meetings::defaults::{self, Defaults};
use crate::modules::meetings::meter::{Level, OnLevel};
use crate::modules::meetings::runtime::{self, LEVEL_CHANGED, MeetingsState, MeterState, Root};
use crate::modules::meetings::service::MeetingError;
use crate::modules::meetings::sources::{self, Mic, Others, Source};
use crate::ports::PortError;
use crate::ports::app_probe::AppProbe;
use crate::ports::audio::AudioCapture;

/// Every window whose app's audio can be recorded, for "The others".
#[tauri::command]
pub async fn meeting_sources() -> Result<Vec<Source>, PortError> {
    Ok(sources::sources(
        &WindowsAppProbe.snapshot()?,
        std::process::id(),
    ))
}

/// The active microphones; async so COM runs off the main (STA) thread.
#[tauri::command]
pub async fn meeting_microphones() -> Result<Vec<Microphone>, PortError> {
    WasapiCapture::microphones()
}

/// What the card starts with, and Settings › Meetings shows.
#[tauri::command]
pub fn meeting_recording_defaults(root: State<'_, Root>) -> Defaults {
    defaults::load(&root.0)
}

#[tauri::command]
pub fn set_meeting_recording_defaults(
    root: State<'_, Root>,
    defaults: Defaults,
) -> Result<(), MeetingError> {
    Ok(defaults::save(&root.0, &defaults)?)
}

/// RF-27: recording from the view's Start button; `mic` `None` records no microphone, `language` `None` mixes
/// Spanish and English.
#[tauri::command]
pub async fn start_meeting(
    app: AppHandle,
    others: Others,
    mic: Option<Mic>,
    language: Option<String>,
) -> Result<Uuid, MeetingError> {
    let id = app
        .state::<MeetingsState>()
        .lock()
        .unwrap()
        .start(others, mic, language)?;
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

/// Measures `others` and `mic` (either maybe none) for the view's meters (`meeting-level` events) until
/// `stop_meeting_meter` or the main window closes.
#[tauri::command]
pub async fn meeting_meter(app: AppHandle, others: Option<Others>, mic: Option<Mic>) {
    let capture: Arc<dyn AudioCapture> = Arc::new(WasapiCapture);
    let handle = app.clone();
    let on_level: OnLevel = Arc::new(move |level: Level| {
        let _ = handle.emit(LEVEL_CHANGED, level);
        handle.get_webview_window(main_window::LABEL).is_some()
    });
    app.state::<MeterState>().lock().unwrap().start(
        &capture,
        others.as_ref().map(Others::source),
        mic.as_ref().map(Mic::source),
        on_level,
    );
}

#[tauri::command]
pub fn stop_meeting_meter(meter: State<'_, MeterState>) {
    meter.lock().unwrap().stop();
}
