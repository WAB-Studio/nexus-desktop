use tauri::{AppHandle, State};

use super::error::ErrorDto;
use crate::bar;
use crate::settings::SettingsState;

/// Settings calls it with the accelerator the person picks, e.g. `"Ctrl+Shift+K"`; it is kept for the next start.
#[tauri::command]
pub fn set_bar_shortcut(
    app: AppHandle,
    settings: State<SettingsState>,
    accelerator: String,
) -> Result<(), ErrorDto> {
    bar::set_shortcut(&app, &accelerator)?;
    Ok(settings.update(|s| s.shortcut = Some(accelerator))?)
}

/// The bar's sign-in notice (RNF-05): the main window, which shows only the sign-in while signed out.
#[tauri::command]
pub fn open_main_window(app: AppHandle) {
    crate::main_window::open(&app);
}
