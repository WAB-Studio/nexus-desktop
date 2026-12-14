//! The redesign's tray menu (`tray_menu`): what it shows, its entries and its height.

use tauri::AppHandle;

use crate::tray;
use crate::tray_menu::{self as menu, TrayMenuView};

#[tauri::command(async)]
pub fn tray_menu(app: AppHandle) -> TrayMenuView {
    menu::view(&app)
}

/// An entry's id (`tray::act`); `close` only hides the menu (Esc).
#[tauri::command(async)]
pub fn tray_menu_action(app: AppHandle, action: String) {
    if let Err(e) = menu::hide(&app) {
        log::warn!("tray menu not hidden: {e}");
    }
    if action != "close" {
        tray::act(&app, &action);
    }
}

#[tauri::command(async)]
pub fn fit_tray_menu(app: AppHandle, height: f64) {
    if let Err(e) = menu::fit(&app, height) {
        log::warn!("tray menu not fitted: {e}");
    }
}
