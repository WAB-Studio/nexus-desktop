use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, Manager};

use crate::bar;
use crate::i18n::text;

const QUIT: &str = "quit";

/// Left click opens the bar (RF-01); the menu is on the right click.
pub fn create(app: &App) -> tauri::Result<()> {
    let quit = MenuItem::with_id(app, QUIT, text("app.quit"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&quit])?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().expect("missing icon").clone())
        .tooltip(text("app.name"))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if event.id() == QUIT {
                app.exit(0);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                bar::show(tray.app_handle());
            }
        })
        .build(app)?;
    // Modules put their status lines on top of the menu (TimeLog, RF-24).
    app.manage(menu);
    Ok(())
}
