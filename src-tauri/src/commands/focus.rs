//! RF-59: Focus mode in Settings and the tray.

use tauri::AppHandle;

use crate::modules::focus::runtime::{self, FocusView};
use crate::modules::focus::suggestions::Suggestion;
use crate::ports::PortError;
use crate::settings::SettingsError;

#[tauri::command(async)]
pub fn focus_state(app: AppHandle) -> FocusView {
    runtime::view(&app)
}

#[tauri::command(async)]
pub fn set_focus(app: AppHandle, on: bool) -> Result<(), SettingsError> {
    runtime::set(&app, on)
}

#[tauri::command(async)]
pub fn set_focus_lists(
    app: AppHandle,
    games: Vec<String>,
    sites: Vec<String>,
) -> Result<(), SettingsError> {
    log::info!(
        "focus: lists saved, {} games, {} sites",
        games.len(),
        sites.len()
    );
    runtime::set_lists(&app, games, sites)
}

/// Off the main thread: it reads two weeks of TimeLog's events. `null` while TimeLog is off.
#[tauri::command]
pub async fn focus_suggestions(app: AppHandle) -> Result<Option<Vec<Suggestion>>, PortError> {
    tauri::async_runtime::spawn_blocking(move || runtime::suggestions(&app))
        .await
        .map_err(|e| PortError::Failed(e.to_string()))?
}
