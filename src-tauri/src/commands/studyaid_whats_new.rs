//! What is new in studyAid in this version of Nexus (RF-34). Its texts are the page's; here, whether they were closed.

use tauri::{AppHandle, State};

use crate::settings::{SettingsError, SettingsState};

/// This version, until what is new in it is closed.
#[tauri::command(async)]
pub fn studyaid_whats_new(app: AppHandle, settings: State<SettingsState>) -> Option<String> {
    let version = app.package_info().version.to_string();
    (settings.get().studyaid_news.as_ref() != Some(&version)).then_some(version)
}

#[tauri::command(async)]
pub fn studyaid_close_whats_new(
    app: AppHandle,
    settings: State<SettingsState>,
) -> Result<(), SettingsError> {
    let version = app.package_info().version.to_string();
    settings.update(|s| s.studyaid_news = Some(version))
}
