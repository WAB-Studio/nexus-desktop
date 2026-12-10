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
