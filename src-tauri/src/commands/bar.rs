use tauri::{AppHandle, Manager, State};

use super::error::ErrorDto;
use crate::adapters::windows::desktop;
use crate::bar;
use crate::modules::meetings::runtime::PROMPT_WINDOW;
use crate::settings::SettingsState;

/// Settings calls it with the accelerator the person picks, e.g. `"Ctrl+Shift+K"`; it is kept for the next start.
#[tauri::command(async)]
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
#[tauri::command(async)]
pub fn open_main_window(app: AppHandle, view: Option<String>) {
    match view {
        Some(view) => crate::main_window::open_view(&app, &view),
        None => crate::main_window::open(&app),
    }
}

/// A link in rendered Markdown (an answer, a note's text) opens in the default browser, never inside a Nexus window.
/// Only web and mail links: a page can't make the core open a file or another program.
#[tauri::command(async)]
pub fn open_link(url: String) {
    let allowed = url::Url::parse(&url)
        .is_ok_and(|parsed| matches!(parsed.scheme(), "http" | "https" | "mailto"));
    if !allowed {
        log::warn!("open_link: refused a link that isn't web or mail");
        return;
    }
    if let Err(e) = tauri_plugin_opener::open_url(&url, None::<&str>) {
        log::warn!("open_link: could not open the browser: {e}");
    }
}

/// RF-01: the bar's card was closed while Claude or the app was still working; what they gave shows again, without
/// taking the focus from what the person is doing now.
#[tauri::command(async)]
pub fn show_bar_result(app: AppHandle) {
    bar::show_inactive(&app);
}

/// RF-01: the bar closed, or a blur or Esc left it open, and why: one of the UI's fixed codes, never what was typed.
/// RF-57: a screen frame Claude didn't take goes when the bar closes, not when a blur leaves it open.
#[tauri::command(async)]
pub fn log_bar_close(app: AppHandle, why: String, kept: bool) {
    match kept {
        true => log::info!("bar: close refused ({why})"),
        false => {
            log::info!("bar: closed ({why})");
            crate::screen::release(&app, "the bar closed");
            bar::hide(&app);
        }
    }
}

/// RF-01: the bar lost the focus; like a launcher it hides on a click anywhere else, Nexus's main window included.
/// The meeting prompt taking it, the bar itself still in front (a blur inside its own window) or no window in front
/// yet leave the bar open.
#[tauri::command(async)]
pub fn bar_focus_left_nexus(app: AppHandle) -> bool {
    let front = desktop::foreground_window();
    let stays = [PROMPT_WINDOW, bar::LABEL].iter().any(|label| {
        app.get_webview_window(label)
            .and_then(|window| window.hwnd().ok())
            .is_some_and(|hwnd| hwnd.0 as isize == front)
    });
    front != 0 && !stays
}
