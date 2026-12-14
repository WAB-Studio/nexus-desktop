//! RF-28: the recordings' notifications: their switch (Meetings settings › General) and their ×.

use tauri::AppHandle;
use uuid::Uuid;

use crate::modules::meetings::{notification, runtime};
use crate::settings::SettingsError;

#[tauri::command(async)]
pub fn meeting_notification(app: AppHandle) -> bool {
    notification::on(&app)
}

#[tauri::command(async)]
pub fn set_meeting_notification(app: AppHandle, on: bool) -> Result<(), SettingsError> {
    notification::set_on(&app, on)
}

/// The recordings whose notification shows now; then `meeting-notifications-changed`.
#[tauri::command(async)]
pub fn meeting_notifications_shown(app: AppHandle) -> Vec<Uuid> {
    notification::shown(&app, &runtime::current(&app))
}

/// Async so closing the window doesn't block the main thread (a Windows deadlock).
#[tauri::command]
pub async fn close_meeting_notification(app: AppHandle, id: Uuid) {
    notification::close(&app, id);
}
