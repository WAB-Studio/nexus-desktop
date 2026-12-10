//! RF-44: Settings › Notifications.

use tauri::AppHandle;

use crate::notifications::{self, NotificationsView};
use crate::settings::SettingsError;

#[tauri::command]
pub fn notification_settings(app: AppHandle) -> NotificationsView {
    notifications::view(&app)
}

#[tauri::command]
pub fn set_notification_kind(app: AppHandle, kind: String, on: bool) -> Result<(), SettingsError> {
    notifications::set_kind(&app, &kind, on)
}
