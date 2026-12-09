use tauri::App;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

use crate::bar;
use crate::i18n::text;

const QUIT: &str = "quit";

/// Left click opens the bar (RF-01); the menu is on the right click.
pub fn create(app: &App) -> tauri::Result<()> {
    let quit = MenuItem::with_id(app, QUIT, text("app.quit"), true, None::<&str>)?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().expect("missing icon").clone())
        .tooltip(text("app.name"))
        .menu(&Menu::with_items(app, &[&quit])?)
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
    Ok(())
}
