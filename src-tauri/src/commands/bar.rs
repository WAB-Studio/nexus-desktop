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
    // `update` keeps a change in memory even when the file isn't written: put the old one back then.
    let previous = settings.get().shortcut;
    let save = || -> Result<(), ErrorDto> {
        settings
            .update(|s| s.shortcut = Some(accelerator.clone()))
            .inspect_err(|_| {
                let _ = settings.update(|s| s.shortcut = previous);
            })?;
        Ok(())
    };
    bar::set_shortcut(&app, &accelerator, save)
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

/// The home's ask field (RF-01): shows the bar, and with a phrase has it interpret it, as the shortcut and a
/// selected word do.
#[tauri::command]
pub fn ask_bar(app: AppHandle, text: Option<String>) {
    match text.as_deref().map(str::trim) {
        Some(text) if !text.is_empty() => bar::ask(&app, text, None),
        _ => bar::show(&app),
    }
}

/// RF-01: the bar lost the focus; like a launcher it hides on a click anywhere else, Nexus's main window included.
/// The meeting prompt taking it, the bar itself still in front (a blur inside its own window) or no window in front
/// yet leave the bar open.
#[tauri::command]
pub fn bar_focus_left_nexus(app: AppHandle) -> bool {
    let front = desktop::foreground_window();
    let stays = [PROMPT_WINDOW, bar::LABEL].iter().any(|label| {
        app.get_webview_window(label)
            .and_then(|window| window.hwnd().ok())
            .is_some_and(|hwnd| hwnd.0 as isize == front)
    });
    front != 0 && !stays
}
