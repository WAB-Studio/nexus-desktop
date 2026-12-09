use tauri::AppHandle;

use crate::bar::{self, ShortcutError};

/// Settings (T12) calls it with the accelerator the user picks, e.g. `"Ctrl+Shift+K"`.
#[tauri::command]
pub fn set_bar_shortcut(app: AppHandle, accelerator: String) -> Result<(), ShortcutError> {
    bar::set_shortcut(&app, &accelerator)
}
