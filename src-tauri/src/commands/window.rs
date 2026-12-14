use tauri::AppHandle;

use crate::main_window::{self, Bounds, ViewError};
use crate::settings::SettingsError;
use crate::{web_tab, web_zoom};

/// `focus` moves the keyboard into the website: on a selection, not on a resize. `None` while its first page
/// loads, else whether it loaded.
#[tauri::command]
pub async fn show_web_view(
    app: AppHandle,
    module: String,
    bounds: Bounds,
    focus: bool,
) -> Result<Option<bool>, ViewError> {
    main_window::show_web(&app, &module, bounds, focus).await
}

#[tauri::command]
pub async fn hide_web_views(app: AppHandle) -> Result<(), ViewError> {
    main_window::hide_webs(&app).await
}

/// RF-63: `module`'s website zoom, in percent.
#[tauri::command(async)]
pub fn web_zoom(app: AppHandle, module: String) -> u32 {
    web_zoom::percent(&app, &module)
}

#[tauri::command(async)]
pub fn reset_web_zoom(app: AppHandle, module: String) -> Result<(), SettingsError> {
    web_zoom::reset(&app, &module, &format!("{}{module}", main_window::WEB))
}

/// RF-34: `module`'s second tab, `None` without one.
#[tauri::command(async)]
pub fn web_tab(app: AppHandle, module: String) -> Option<web_tab::Tab> {
    web_tab::tab(&app, &module)
}

/// `front`: the second tab shows, else the website.
#[tauri::command]
pub async fn choose_web_tab(app: AppHandle, module: String, front: bool) -> Result<(), ViewError> {
    Ok(web_tab::choose(&app, &module, front).await?)
}

#[tauri::command]
pub async fn close_web_tab(app: AppHandle, module: String) -> Result<(), ViewError> {
    Ok(web_tab::close(&app, &module).await?)
}
