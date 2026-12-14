//! RF-47: the notification switches in Settings › Focus.

use tauri::AppHandle;

use crate::notifications::{self, NotificationsView};
use crate::settings::SettingsError;

#[tauri::command(async)]
pub fn notification_settings(app: AppHandle) -> NotificationsView {
    notifications::view(&app)
}

#[tauri::command(async)]
pub fn set_notification_kind(app: AppHandle, kind: String, on: bool) -> Result<(), SettingsError> {
    log::info!("settings: notification {kind} → {on}");
    notifications::set_kind(&app, &kind, on)
}
