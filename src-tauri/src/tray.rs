use tauri::App;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

use crate::i18n::text;
use crate::{bar, main_window};

const OPEN: &str = "open";
const QUIT: &str = "quit";

/// Left click opens the bar (RF-01); the menu is on the right click.
pub fn create(app: &App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, OPEN, text("app.open"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, text("app.quit"), true, None::<&str>)?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().expect("missing icon").clone())
        .tooltip(text("app.name"))
        .menu(&Menu::with_items(app, &[&open, &quit])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => main_window::open(app),
            QUIT => app.exit(0),
            _ => {}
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
