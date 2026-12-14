//! The "Record a meeting" card (RF-27, RF-28): what can be recorded, the choices remembered for next time,
//! the meters before recording, and starting, pausing and changing a recording's sources.

use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::adapters::windows::app_probe::{self, WindowsAppProbe};
use crate::adapters::windows::audio_capture::{Microphone, WasapiCapture};
use crate::main_window;
use crate::modules::meetings::defaults::{self, Defaults};
use crate::modules::meetings::meter::{Level, OnLevel};
use crate::modules::meetings::runtime::{self, LEVEL_CHANGED, MeetingsState, MeterState, Root};
use crate::modules::meetings::service::MeetingError;
use crate::modules::meetings::service::change::Change;
use crate::modules::meetings::sources::{self, Mic, Others, Source};
use crate::ports::PortError;
use crate::ports::app_probe::AppProbe;
use crate::settings;

/// Every program playing audio now, for "The others" (after "All system audio").
#[tauri::command]
pub async fn meeting_sources() -> Result<Vec<Source>, PortError> {
    Ok(sources::sources(
        &WindowsAppProbe.snapshot()?,
        std::process::id(),
        &app_probe::players()?,
        app_probe::description,
    ))
}

/// The active microphones; async so COM runs off the main (STA) thread.
#[tauri::command]
pub async fn meeting_microphones() -> Result<Vec<Microphone>, PortError> {
    WasapiCapture::microphones()
}

/// What the card starts with: the last Start's choices.
#[tauri::command(async)]
pub fn meeting_recording_defaults(root: State<'_, Root>) -> Defaults {
    defaults::load(&root.0)
}

/// RF-27: recording from the view's Start button; `mic` `None` records no microphone. Deepgram's language is the
/// Meetings setting.
#[tauri::command]
pub async fn start_meeting(
    app: AppHandle,
    others: Others,
    mic: Option<Mic>,
) -> Result<Uuid, MeetingError> {
    // RF-64: nothing records before the privacy policy is accepted.
    if !settings::consented(&app) {
        return Err(MeetingError::Source("privacy policy not accepted".into()));
    }
    let id = app
        .state::<MeetingsState>()
        .lock()
        .unwrap()
        .start(others, mic)?;
    runtime::log_refresh(&app);
    Ok(id)
}

#[tauri::command]
pub async fn pause_meeting(app: AppHandle, id: Uuid, paused: bool) -> Result<(), MeetingError> {
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .pause(id, paused)?;
    runtime::log_refresh(&app);
    Ok(())
}

/// "The others" hear another program, or all audio, from now on.
#[tauri::command]
pub async fn change_meeting_others(
    app: AppHandle,
    id: Uuid,
    others: Others,
) -> Result<(), MeetingError> {
    change(&app, id, Change::Others(others)).await
}

/// "Me" is another microphone, or none, from now on.
#[tauri::command]
pub async fn change_meeting_mic(
    app: AppHandle,
    id: Uuid,
    mic: Option<Mic>,
) -> Result<(), MeetingError> {
    change(&app, id, Change::Mic(mic)).await
}

/// How long a device gets to open before the change counts as failed.
const SWITCH_WAIT: Duration = Duration::from_secs(10);

/// Also used when Windows moves the default microphone mid-meeting (`runtime`).
pub(crate) async fn change(app: &AppHandle, id: Uuid, change: Change) -> Result<(), MeetingError> {
    let answer = app
        .state::<MeetingsState>()
        .lock()
        .unwrap()
        .switch(id, &change)?;
    let opened = tauri::async_runtime::spawn_blocking(move || answer.recv_timeout(SWITCH_WAIT))
        .await
        .map_err(|e| MeetingError::Source(e.to_string()))?;
    match opened {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return Err(MeetingError::Source(e.to_string())),
        Err(_) => return Err(MeetingError::Source("the device didn't answer".into())),
    }
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .switched(id, change)?;
    runtime::log_refresh(app);
    Ok(())
}

/// Measures `others` and `mic` (either maybe none) for the view's meters (`meeting-level` events) until
/// `stop_meeting_meter` or the main window closes.
#[tauri::command]
pub async fn meeting_meter(app: AppHandle, others: Option<Others>, mic: Option<Mic>) {
    // Test mode: the fake audio, unless the test MCP's `real_meters` asked for the PC's.
    let capture = app.state::<MeetingsState>().lock().unwrap().meter_capture();
    let handle = app.clone();
    let on_level: OnLevel = Arc::new(move |level: Level| {
        // Many times a second; an emit fails only while the app closes.
        let _ = handle.emit(LEVEL_CHANGED, level);
        // The window, not `get_webview_window`: that is `None` once the window holds an app's child webview
        // (HomeFund, Nodex...), which ended every meter after its first level and froze the view's readings.
        handle.get_window(main_window::LABEL).is_some()
    });
    app.state::<MeterState>().lock().unwrap().start(
        &capture,
        others.as_ref().map(Others::source),
        mic.as_ref().map(Mic::source),
        on_level,
    );
}

#[tauri::command(async)]
pub fn stop_meeting_meter(meter: State<'_, MeterState>) {
    meter.lock().unwrap().stop();
}
