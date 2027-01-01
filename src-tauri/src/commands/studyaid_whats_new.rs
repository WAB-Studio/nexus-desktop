//! What is new in studyAid since the person last closed it (RF-34). Its texts are the page's; here, the two versions.

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::settings::{SettingsError, SettingsState};

#[derive(Serialize)]
pub struct Versions {
    now: String,
    /// The one it was closed in; `None`: never.
    closed: Option<String>,
}

#[tauri::command(async)]
pub fn studyaid_whats_new(app: AppHandle, settings: State<SettingsState>) -> Versions {
    Versions {
        now: app.package_info().version.to_string(),
        closed: settings.get().studyaid_news,
    }
}

#[tauri::command(async)]
pub fn studyaid_close_whats_new(
    app: AppHandle,
    settings: State<SettingsState>,
) -> Result<(), SettingsError> {
    let version = app.package_info().version.to_string();
    settings.update(|s| s.studyaid_news = Some(version))
}
