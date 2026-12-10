use tauri::{AppHandle, Manager, State};

use super::error::ErrorDto;
use crate::adapters::windows::desktop;
use crate::bar;
use crate::modules::meetings::runtime::PROMPT_WINDOW;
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

/// The bar's sign-in notice (RNF-05): the main window, which shows only the sign-in while signed out. With a
/// `view` (`settings`, a module's id) it opens on that view.
#[tauri::command]
pub fn open_main_window(app: AppHandle, view: Option<String>) {
    match view {
        Some(view) => crate::main_window::open_view(&app, &view),
        None => crate::main_window::open(&app),
    }
}

/// RF-01: the bar lost the focus; like a launcher it hides on a click anywhere else, Nexus's main window included.
/// Only the meeting prompt taking it, or no window in front yet, leaves the bar open.
#[tauri::command]
pub fn bar_focus_left_nexus(app: AppHandle) -> bool {
    let front = desktop::foreground_window();
    let prompt = app
        .get_webview_window(PROMPT_WINDOW)
        .and_then(|window| window.hwnd().ok())
        .map(|hwnd| hwnd.0 as isize);
    front != 0 && Some(front) != prompt
}
