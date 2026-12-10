//! RF-44: the sidebar's private mode switch.

use tauri::AppHandle;

use crate::core::private_mode::{Length, PrivateStatus};
use crate::private_mode::{self, PrivateError};

#[tauri::command]
pub fn private_mode(app: AppHandle) -> PrivateStatus {
    private_mode::status(&app)
}

/// `stop_recording` is the person's answer once a meeting was found recording; without it, `recording`.
#[tauri::command]
pub async fn set_private_mode(
    app: AppHandle,
    length: Length,
    stop_recording: Option<bool>,
) -> Result<PrivateStatus, PrivateError> {
    // Off the main thread: stopping a recording waits for the recorder and closes the prompt window.
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        private_mode::turn_on(&handle, length, stop_recording)
    })
    .await
    .unwrap_or_else(|e| {
        log::error!("private mode not turned on: {e}");
        Ok(private_mode::status(&app))
    })
}

#[tauri::command]
pub fn end_private_mode(app: AppHandle) {
    private_mode::turn_off(&app);
}
