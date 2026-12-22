//! Settings view (RF-40, RF-41, RF-43). Module switches and the shortcut have their own commands in
//! `modules.rs` and `bar.rs`; both save to the same settings file.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

use super::modules::Registry;
use crate::adapters::claude::{self, ClaudeInterpreter};
use crate::adapters::whisper::model;
use crate::core::settings::{Language, StudySettings, Theme};
use crate::settings::{self, Appearance, SettingsError, SettingsState};
use crate::{bar, dictation, i18n, logging, modules, tray, wake};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    shortcut: String,
    language: Language,
    accent: Option<String>,
    theme: Theme,
    claude_model: String,
    claude_models: &'static [&'static str],
    whisper_model: String,
    /// Nexus needs one and none is here nor chosen: it asks which to install.
    whisper_asks: bool,
    whisper_models: Vec<dictation::ModelInfo>,
    wake_word: bool,
    wake_learn: bool,
    wake_screenshot: bool,
    autostart: bool,
    version: String,
    study: StudySettings,
}

/// The extension of a rules file being saved, before it takes the real name.
const TEMPORARY: &str = "tmp";
const STALE_TEMPORARY: std::time::Duration = std::time::Duration::from_secs(60);

/// A module's editable rules file, `<config>/rules/<module>/<file>`.
#[derive(Serialize, PartialEq)]
pub struct RulesFile {
    module: String,
    file: String,
}

#[tauri::command(async)]
pub fn settings(app: AppHandle, state: State<SettingsState>) -> SettingsView {
    let current = state.get();
    SettingsView {
        shortcut: current
            .shortcut
            .unwrap_or_else(|| bar::DEFAULT_SHORTCUT.into()),
        language: current.language,
        accent: current.accent,
        theme: current.theme,
        claude_model: current
            .claude_model
            .filter(|m| claude::MODELS.contains(&m.as_str()))
            .unwrap_or_else(|| claude::DEFAULT_MODEL.into()),
        claude_models: claude::MODELS,
        whisper_asks: dictation::asks_for_model(&app),
        whisper_model: current
            .whisper_model
            .unwrap_or_else(|| model::DEFAULT_MODEL.name().into()),
        whisper_models: dictation::models(&app),
        wake_word: current.wake_word,
        wake_learn: current.wake_learn.unwrap_or(true),
        wake_screenshot: current.wake_screenshot.unwrap_or(true),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        version: app.package_info().version.to_string(),
        study: current.study,
    }
}

/// Every window asks for it when it loads, then follows `appearance-changed`.
#[tauri::command(async)]
pub fn appearance(app: AppHandle) -> Appearance {
    settings::appearance(&app)
}

#[tauri::command(async)]
pub fn set_language(
    app: AppHandle,
    state: State<SettingsState>,
    language: Language,
) -> Result<(), SettingsError> {
    log::info!("settings: language → {language:?}");
    i18n::set_language(language);
    tray::refresh(&app);
    settings::emit_appearance(&app);
    state.update(|s| s.language = language)
}

/// `None` keeps the default sage; otherwise a `#rrggbb` color.
#[tauri::command(async)]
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
    log::info!("settings: accent → {accent:?}");
    state.update(|s| s.accent = accent)?;
    settings::emit_appearance(&app);
    Ok(())
}

/// RF-50: applied to every window at once, no restart.
#[tauri::command(async)]
pub fn set_theme(
    app: AppHandle,
    state: State<SettingsState>,
    theme: Theme,
) -> Result<(), SettingsError> {
    log::info!("settings: theme → {theme:?}");
    settings::apply_theme(&app, theme);
    state.update(|s| s.theme = theme)
}

#[tauri::command(async)]
pub fn set_claude_model(
    interpreter: State<ClaudeInterpreter>,
    state: State<SettingsState>,
    model: String,
) -> Result<(), SettingsError> {
    if !claude::MODELS.contains(&model.as_str()) {
        return Err(SettingsError::InvalidValue(model));
    }
    log::info!("settings: Claude model → {model}");
    interpreter.set_model(&model);
    state.update(|s| s.claude_model = Some(model))
}

/// RF-56: "Hey Nexus" on or off; the microphone is listened to only while on.
#[tauri::command(async)]
pub fn set_wake_word(
    app: AppHandle,
    state: State<SettingsState>,
    enabled: bool,
) -> Result<(), SettingsError> {
    log::info!("settings: Hey Nexus → {enabled}");
    state.update(|s| s.wake_word = enabled)?;
    wake::set_enabled(&app, enabled);
    Ok(())
}

/// RF-55: whether detections the person keeps or cancels teach the verifier.
#[tauri::command(async)]
pub fn set_wake_learn(state: State<SettingsState>, enabled: bool) -> Result<(), SettingsError> {
    log::info!("settings: Hey Nexus learns → {enabled}");
    state.update(|s| s.wake_learn = Some(enabled))
}

/// RF-57: whether the bar grabs the screen when it opens and Claude is offered `capture_screen`.
#[tauri::command(async)]
pub fn set_wake_screenshot(
    app: AppHandle,
    state: State<SettingsState>,
    enabled: bool,
) -> Result<(), SettingsError> {
    log::info!("settings: screen with the bar → {enabled}");
    state.update(|s| s.wake_screenshot = Some(enabled))?;
    crate::adapters::session::feed_claude(&app);
    if !enabled {
        crate::screen::release(&app, "Screenshot turned off");
    }
    Ok(())
}

/// RF-60: the study reminder, by studyAid's goals or after days without a session, or none.
#[tauri::command(async)]
pub fn set_study_reminder(
    state: State<SettingsState>,
    enabled: bool,
    goals: bool,
) -> Result<(), SettingsError> {
    log::info!("settings: study reminder → {enabled}, by goals {goals}");
    state.update(|s| {
        s.study = StudySettings {
            reminder: enabled,
            goals,
        }
    })
}

/// RF-60: this week against studyAid's goal and what waits, for Settings; none before studyAid was ever read.
#[tauri::command]
pub async fn study_goals(app: AppHandle) -> Option<modules::studyaid::goals::Summary> {
    modules::studyaid::goals::summary(&app).await
}

/// Kept by Windows (the Run key); the settings file only remembers that the person chose.
#[tauri::command(async)]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), SettingsError> {
    log::info!("settings: start with Windows → {enabled}");
    let autostart = app.autolaunch();
    match enabled {
        true => autostart.enable(),
        false => autostart.disable(),
    }
    .map_err(|e| SettingsError::Autostart(e.to_string()))?;
    app.state::<crate::settings::SettingsState>()
        .update(|settings| settings.autostart_decided = true)
}

#[tauri::command(async)]
pub fn rules_files(app: AppHandle) -> Result<Vec<RulesFile>, SettingsError> {
    let mut files = Vec::new();
    for module in read_dir(&rules_dir(&app)?) {
        // Its `.default` markers aren't for editing; a `.tmp` is what a save cut short left behind.
        for file in read_dir(&module)
            .into_iter()
            .filter(|file| !modules::rules_file::is_marker(file))
        {
            if file
                .extension()
                .is_some_and(|extension| extension == TEMPORARY)
            {
                // Not one being saved right now by another window.
                let stale = fs::metadata(&file)
                    .and_then(|meta| meta.modified())
                    .is_ok_and(|at| at.elapsed().is_ok_and(|age| age > STALE_TEMPORARY));
                if stale {
                    // An old temporary file: one still in use stays and is tried again next time.
                    let _ = fs::remove_file(&file);
                }
                continue;
            }
            files.push(RulesFile {
                module: name(&module),
                file: name(&file),
            });
        }
    }
    Ok(files)
}

/// The person's copy of a rules file (RF-41). Only a file `rules_files` lists: the UI can't name any other path.
#[tauri::command(async)]
pub fn read_rules_file(
    app: AppHandle,
    module: String,
    file: String,
) -> Result<String, SettingsError> {
    fs::read_to_string(listed(&app, module, file)?)
        .map_err(|e| SettingsError::NotOpened(e.to_string()))
}

/// The rules shipped with Nexus, for "Restore default".
#[tauri::command(async)]
pub fn default_rules_file(module: String, file: String) -> Result<String, SettingsError> {
    modules::default_rules(&module, &file)
        .map(Into::into)
        .ok_or(SettingsError::InvalidValue(file))
}

/// Saves through a temporary file, so a failed write never leaves half a file; the next phrase already uses
/// the new rules. TimeLog's exclusions are read again on every upload.
#[tauri::command(async)]
pub fn write_rules_file(
    app: AppHandle,
    registry: State<Registry>,
    module: String,
    file: String,
    text: String,
) -> Result<(), SettingsError> {
    let path = listed(&app, module.clone(), file.clone())?;
    let temporary = path.with_extension(TEMPORARY);
    fs::write(&temporary, &text)
        .and_then(|()| fs::rename(&temporary, &path))
        .map_err(|e| SettingsError::NotSaved(e.to_string()))?;
    if file == modules::RULES_FILE {
        registry
            .write()
            .unwrap()
            .set_rules(&module, text)
            .map_err(|e| SettingsError::InvalidValue(e.to_string()))?;
    }
    log::info!("settings: rules file {module}/{file} saved");
    Ok(())
}

fn listed(app: &AppHandle, module: String, file: String) -> Result<PathBuf, SettingsError> {
    let wanted = RulesFile { module, file };
    if !rules_files(app.clone())?.contains(&wanted) {
        return Err(SettingsError::InvalidValue(wanted.file));
    }
    Ok(rules_dir(app)?.join(&wanted.module).join(&wanted.file))
}

#[tauri::command(async)]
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
