use tauri::{AppHandle, State};

use crate::claude_code::{self, ClaudeCode};
use crate::settings::{SettingsError, SettingsState};
use crate::updater::UpdateError;

/// RF-40: what is known of the PC's Claude Code; it is read again meanwhile, and `claude-code-changed` says it.
#[tauri::command(async)]
pub fn claude_code(app: AppHandle) -> ClaudeCode {
    let reading = app.clone();
    tauri::async_runtime::spawn(async move { claude_code::read(&reading).await });
    claude_code::now(&app)
}

#[tauri::command]
pub async fn update_claude_code(app: AppHandle) -> Result<(), UpdateError> {
    claude_code::update(&app).await
}

#[tauri::command(async)]
pub fn set_claude_auto_update(
    state: State<SettingsState>,
    enabled: bool,
) -> Result<(), SettingsError> {
    log::info!("settings: Claude Code updates by itself → {enabled}");
    state.update(|s| s.claude_auto_update = Some(enabled))
}
