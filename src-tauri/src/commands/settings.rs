//! Settings view (RF-40, RF-41, RF-43). Module switches and the shortcut have their own commands in
//! `modules.rs` and `bar.rs`; both save to the same settings file.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

use crate::adapters::claude::{self, ClaudeInterpreter};
use crate::adapters::whisper::model;
use crate::core::settings::Language;
use crate::settings::{self, Appearance, SettingsError, SettingsState};
use crate::{bar, i18n, logging, tray};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    shortcut: String,
    language: Language,
    accent: Option<String>,
    claude_model: String,
    claude_models: &'static [&'static str],
    whisper_model: String,
    whisper_models: &'static [&'static str],
    autostart: bool,
    version: String,
}

/// A module's editable rules file, `<config>/rules/<module>/<file>`.
#[derive(Serialize, PartialEq)]
pub struct RulesFile {
    module: String,
    file: String,
}

#[tauri::command]
pub fn settings(app: AppHandle, state: State<SettingsState>) -> SettingsView {
    let current = state.get();
    SettingsView {
        shortcut: current
            .shortcut
            .unwrap_or_else(|| bar::DEFAULT_SHORTCUT.into()),
        language: current.language,
        accent: current.accent,
        claude_model: current
            .claude_model
            .unwrap_or_else(|| claude::DEFAULT_MODEL.into()),
        claude_models: claude::MODELS,
        whisper_model: current
            .whisper_model
            .unwrap_or_else(|| model::DEFAULT_MODEL.name().into()),
        whisper_models: model::MODELS,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        version: app.package_info().version.to_string(),
    }
}

/// Every window asks for it when it loads, then follows `appearance-changed`.
#[tauri::command]
pub fn appearance(app: AppHandle) -> Appearance {
    settings::appearance(&app)
}

#[tauri::command]
pub fn set_language(
    app: AppHandle,
    state: State<SettingsState>,
    language: Language,
) -> Result<(), SettingsError> {
    i18n::set_language(language);
    tray::refresh(&app);
    settings::emit_appearance(&app);
    state.update(|s| s.language = language)
}

/// `None` follows the Windows accent; otherwise a `#rrggbb` color.
#[tauri::command]
pub fn set_accent(
    app: AppHandle,
    state: State<SettingsState>,
    accent: Option<String>,
) -> Result<(), SettingsError> {
    if let Some(color) = &accent
        && !(color.len() == 7
            && color.starts_with('#')
            && color[1..].chars().all(|c| c.is_ascii_hexdigit()))
    {
        return Err(SettingsError::InvalidValue(color.clone()));
    }
    state.update(|s| s.accent = accent)?;
    settings::emit_appearance(&app);
    Ok(())
}

#[tauri::command]
pub fn set_claude_model(
    interpreter: State<ClaudeInterpreter>,
    state: State<SettingsState>,
    model: String,
) -> Result<(), SettingsError> {
    if !claude::MODELS.contains(&model.as_str()) {
        return Err(SettingsError::InvalidValue(model));
    }
    interpreter.set_model(&model);
    state.update(|s| s.claude_model = Some(model))
}

/// Kept by Windows (the Run key), not in the settings file.
#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), SettingsError> {
    let autostart = app.autolaunch();
    match enabled {
        true => autostart.enable(),
        false => autostart.disable(),
    }
    .map_err(|e| SettingsError::Autostart(e.to_string()))
}

#[tauri::command]
pub fn rules_files(app: AppHandle) -> Result<Vec<RulesFile>, SettingsError> {
    let mut files = Vec::new();
    for module in read_dir(&rules_dir(&app)?) {
        for file in read_dir(&module) {
            files.push(RulesFile {
                module: name(&module),
                file: name(&file),
            });
        }
    }
    Ok(files)
}

/// Opens it in the default editor. Only a file `rules_files` lists: the UI can't name any other path.
#[tauri::command]
pub fn open_rules_file(app: AppHandle, module: String, file: String) -> Result<(), SettingsError> {
    let wanted = RulesFile { module, file };
    if !rules_files(app.clone())?.contains(&wanted) {
        return Err(SettingsError::InvalidValue(wanted.file));
    }
    open(
        &app,
        &rules_dir(&app)?.join(&wanted.module).join(&wanted.file),
    )
}

#[tauri::command]
pub fn open_log(app: AppHandle) -> Result<(), SettingsError> {
    let dir = app
        .path()
        .app_log_dir()
        .map_err(|e| SettingsError::NotOpened(e.to_string()))?;
    open(&app, &dir.join(format!("{}.log", logging::FILE_NAME)))
}

fn rules_dir(app: &AppHandle) -> Result<PathBuf, SettingsError> {
    let config = app.path().app_config_dir();
    Ok(config
        .map_err(|e| SettingsError::NotOpened(e.to_string()))?
        .join("rules"))
}

/// The entries of `dir`, sorted; none if it can't be read.
fn read_dir(dir: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|entry| Some(entry.ok()?.path()))
        .collect();
    paths.sort();
    paths
}

fn name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn open(app: &AppHandle, path: &Path) -> Result<(), SettingsError> {
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| SettingsError::NotOpened(e.to_string()))
}
