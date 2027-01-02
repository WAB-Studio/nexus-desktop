//! Settings at runtime (RF-40): loaded and applied first thing at startup, saved on every change.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_autostart::ManagerExt;

use crate::adapters::claude::code::family;
use crate::commands::modules::Registry;
use crate::core::consent;
use crate::core::settings::{Settings, Theme};
use crate::i18n;
use crate::look::Look;

/// Event with the new `Appearance`, for every window.
pub const APPEARANCE_CHANGED: &str = "appearance-changed";

pub struct SettingsState {
    path: PathBuf,
    current: Mutex<Settings>,
}

/// What every window needs to look right: its language, the custom accent (else the sage token) and
/// whether the main window and the bar have a backdrop.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Appearance {
    language: &'static str,
    accent: Option<String>,
    backdrop: bool,
}

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum SettingsError {
    #[error("settings not saved: {0}")]
    NotSaved(String),
    #[error("invalid value: {0}")]
    InvalidValue(String),
    #[error("start with Windows: {0}")]
    Autostart(String),
    #[error("not opened: {0}")]
    NotOpened(String),
}

impl SettingsState {
    pub fn get(&self) -> Settings {
        self.current.lock().unwrap().clone()
    }

    /// Applies `change` and saves the file; the change stays in memory even if saving fails.
    pub fn update(&self, change: impl FnOnce(&mut Settings)) -> Result<(), SettingsError> {
        let mut current = self.current.lock().unwrap();
        change(&mut current);
        current
            .save(&self.path)
            .map_err(|e| SettingsError::NotSaved(e.to_string()))
    }
}

/// What Windows passes when it starts Nexus with the session: it then stays in the tray (RF-07).
pub const AUTOSTART_ARG: &str = "--autostart";
/// What an update that Nexus's window was open for passes to the new version.
pub const WINDOW_ARG: &str = "--window";

/// Whether a start with `args` stays in the tray. The last one says: an update's goes after those Nexus already had.
pub fn stays_in_tray(args: impl Iterator<Item = String>) -> bool {
    args.last().is_some_and(|arg| arg == AUTOSTART_ARG)
}

/// Runs right after the registry is built, before anything that shows text or reads a setting.
pub fn setup(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let path = app.path().app_config_dir()?.join("settings.json");
    let loaded = Settings::load(&path);
    let mut settings = loaded.unwrap_or_default();
    // An older version saved explicit ids (`claude-opus-5-5`), which would stay on that version for ever.
    for model in [
        &mut settings.claude_model,
        &mut settings.meetings.summary_model,
    ] {
        *model = model.as_deref().and_then(family).map(Into::into);
    }
    settings.apply_modules(&mut app.state::<Registry>().write().unwrap());
    i18n::set_language(settings.language);
    // Before any window exists, so each one opens in its theme.
    apply_theme(app.handle(), settings.theme);
    // RF-40: on by default. Not for development builds, which would register a worktree's exe. Decided by a flag,
    // not by a missing file: a file left by a development build or an older version must not skip it.
    if !cfg!(debug_assertions) {
        if !settings.autostart_decided {
            match app.autolaunch().enable() {
                Ok(()) => settings.autostart_decided = true,
                Err(e) => log::warn!("start with Windows not registered: {e}"),
            }
        } else if app.autolaunch().is_enabled().unwrap_or(false)
            // Registered again, so an entry from a version without `AUTOSTART_ARG` gets it.
            && let Err(e) = app.autolaunch().enable()
        {
            log::warn!("start with Windows not refreshed: {e}");
        }
    }
    settings.save(&path)?;
    app.manage(SettingsState {
        path,
        current: Mutex::new(settings),
    });
    Ok(())
}

/// Sets Windows' theme for every window, now and later: their title bars and each webview's
/// `prefers-color-scheme`, which `tokens.css` follows (the embedded websites' "System" mode too).
pub fn apply_theme(app: &AppHandle, theme: Theme) {
    app.set_theme(match theme {
        Theme::System => None,
        Theme::Light => Some(tauri::Theme::Light),
        Theme::Dark => Some(tauri::Theme::Dark),
    });
}

pub fn appearance(app: &AppHandle) -> Appearance {
    Appearance {
        language: i18n::language(),
        accent: app.state::<SettingsState>().get().accent,
        backdrop: app.try_state::<Look>().is_some_and(|look| look.backdrop),
    }
}

pub fn emit_appearance(app: &AppHandle) {
    app.emit(APPEARANCE_CHANGED, appearance(app))
        .expect("the appearance always serializes");
}

/// RF-64: the privacy policy is accepted. Until then nothing is tracked, recorded, listened to or read.
pub fn consented<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<SettingsState>()
        .is_some_and(|state| consent::accepted(&state.current.lock().unwrap()))
}

#[cfg(test)]
mod tests {
    use super::{AUTOSTART_ARG, WINDOW_ARG, stays_in_tray};

    #[test]
    fn an_updated_nexus_opens_where_the_last_one_was() {
        let tray = |args: &[&str]| stays_in_tray(args.iter().map(ToString::to_string));
        assert!(!tray(&["nexus.exe"]));
        assert!(tray(&["nexus.exe", AUTOSTART_ARG]));
        assert!(!tray(&["nexus.exe", AUTOSTART_ARG, WINDOW_ARG]));
        assert!(tray(&[
            "nexus.exe",
            AUTOSTART_ARG,
            WINDOW_ARG,
            AUTOSTART_ARG
        ]));
    }
}
