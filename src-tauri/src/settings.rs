//! Settings at runtime (RF-40): loaded and applied first thing at startup, saved on every change.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;

use crate::commands::modules::Registry;
use crate::core::settings::Settings;
use crate::i18n;

/// Event with the new `Appearance`, for every window.
pub const APPEARANCE_CHANGED: &str = "appearance-changed";

pub struct SettingsState {
    path: PathBuf,
    current: Mutex<Settings>,
}

/// What every window needs to look right: its language and the accent override.
#[derive(Clone, Serialize)]
pub struct Appearance {
    language: &'static str,
    accent: Option<String>,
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

/// Runs right after the registry is built, before anything that shows text or reads a setting.
pub fn setup(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let path = app.path().app_config_dir()?.join("settings.json");
    let loaded = Settings::load(&path);
    let first_start = loaded.is_none();
    let settings = loaded.unwrap_or_default();
    settings.apply_modules(&mut app.state::<Registry>().write().unwrap());
    i18n::set_language(settings.language);
    if first_start {
        settings.save(&path)?;
        // RF-40: on by default. Not for development builds, which would register a worktree's exe.
        if !cfg!(debug_assertions)
            && let Err(e) = app.autolaunch().enable()
        {
            log::warn!("start with Windows not registered: {e}");
        }
    }
    app.manage(SettingsState {
        path,
        current: Mutex::new(settings),
    });
    Ok(())
}

pub fn appearance(app: &AppHandle) -> Appearance {
    Appearance {
        language: i18n::language(),
        accent: app.state::<SettingsState>().get().accent,
    }
}

pub fn emit_appearance(app: &AppHandle) {
    app.emit(APPEARANCE_CHANGED, appearance(app))
        .expect("the appearance always serializes");
}
