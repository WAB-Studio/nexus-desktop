//! RF-44: private mode at runtime. Turned on from the tray, the sidebar or `SHORTCUT`; TimeLog, dictation,
//! meeting prompts and notifications ask `is_on` (a wake word must too) or follow `CHANGED`.

use std::sync::Arc;
use std::time::SystemTime;

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::core::private_mode::{Length, PrivateMode, PrivateStatus};
use crate::settings::SettingsState;
use crate::{main_window, modules, tray};

pub const SHORTCUT: &str = "Ctrl+Alt+P";
/// Event with the new `PrivateStatus`, for the windows and the Rust listeners (TimeLog).
pub const CHANGED: &str = "private-mode-changed";
/// Event with a `Length`: turning it on from the tray or the shortcut found a meeting recording; the main
/// window asks whether to stop it.
pub const ASK: &str = "private-mode-ask";

/// Reaches the UI as `{ code }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum PrivateError {
    /// A meeting records: the caller asks the person, then calls again with the answer.
    #[error("a meeting is recording")]
    Recording,
}

/// After the settings; before TimeLog, dictation, meetings and the notifier, which read it.
pub fn setup(app: &App) {
    let saved = app.state::<SettingsState>().get();
    app.manage(Arc::new(PrivateMode::restored(saved.private_until_off)));
    let shortcut = app
        .global_shortcut()
        .on_shortcut(SHORTCUT, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                toggle(app, None);
            }
        });
    if let Err(e) = shortcut {
        // Not fatal: the tray and the sidebar still turn it on.
        log::warn!("private mode shortcut not registered: {SHORTCUT}: {e}");
    }
}

pub fn mode<R: Runtime>(app: &AppHandle<R>) -> Option<Arc<PrivateMode>> {
    app.try_state::<Arc<PrivateMode>>()
        .map(|mode| mode.inner().clone())
}

/// The hook every observer checks before it listens or tracks.
pub fn is_on<R: Runtime>(app: &AppHandle<R>) -> bool {
    mode(app).is_some_and(|mode| mode.is_on(SystemTime::now()))
}

pub fn status(app: &AppHandle) -> PrivateStatus {
    match mode(app) {
        Some(mode) => mode.status(SystemTime::now()),
        None => PrivateStatus {
            on: false,
            until_ms: None,
        },
    }
}

/// A recording in progress is never stopped silently: without `stop_recording` it answers `Recording`.
/// Blocking when it stops a recording.
pub fn turn_on(
    app: &AppHandle,
    length: Length,
    stop_recording: Option<bool>,
) -> Result<PrivateStatus, PrivateError> {
    let recording = modules::meetings::runtime::is_recording(app);
    match stop_recording {
        None if recording => return Err(PrivateError::Recording),
        Some(true) if recording => modules::meetings::runtime::stop_recordings(app),
        _ => {}
    }
    let Some(mode) = mode(app) else {
        return Ok(status(app));
    };
    mode.start(length, SystemTime::now());
    save(app, Some(length), mode.until_off());
    if let Some(duration) = length.duration() {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(duration).await;
            // Turned on again for longer meanwhile: that one's timer ends it.
            if !mode.is_on(SystemTime::now()) {
                changed(&app);
            }
        });
    }
    changed(app);
    Ok(status(app))
}

pub fn turn_off(app: &AppHandle) {
    if let Some(mode) = mode(app) {
        mode.end();
    }
    save(app, None, false);
    changed(app);
}

/// The tray's and the shortcut's one click: off if on, else on for `length` (the last one chosen by default).
/// With a meeting recording, the main window asks first.
pub fn toggle(app: &AppHandle, length: Option<Length>) {
    if is_on(app) {
        return turn_off(app);
    }
    let length = length.unwrap_or_else(|| app.state::<SettingsState>().get().private_length);
    if let Err(PrivateError::Recording) = turn_on(app, length, None) {
        main_window::open(app);
        let _ = app.emit(ASK, length);
    }
}

fn save(app: &AppHandle, length: Option<Length>, until_off: bool) {
    let saved = app.state::<SettingsState>().update(|settings| {
        if let Some(length) = length {
            settings.private_length = length;
        }
        settings.private_until_off = until_off;
    });
    if let Err(e) = saved {
        log::warn!("private mode not saved: {e}");
    }
}

fn changed(app: &AppHandle) {
    let status = status(app);
    log::info!("private mode {}", if status.on { "on" } else { "off" });
    tray::set_private(app, status);
    if let Err(e) = app.emit(CHANGED, status) {
        log::warn!("private mode change not sent: {e}");
    }
}
