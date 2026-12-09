use tauri::AppHandle;

use crate::main_window::{self, Bounds, ViewError};

/// `focus` moves the keyboard into the website: on a selection, not on a resize.
#[tauri::command]
pub async fn show_web_view(
    app: AppHandle,
    module: String,
    bounds: Bounds,
    focus: bool,
) -> Result<(), ViewError> {
    main_window::show_web(&app, &module, bounds, focus).await
}

#[tauri::command]
pub async fn hide_web_views(app: AppHandle) -> Result<(), ViewError> {
    main_window::hide_webs(&app).await
}
