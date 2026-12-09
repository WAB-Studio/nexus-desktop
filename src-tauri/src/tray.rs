use tauri::App;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;

use crate::i18n::text;

const QUIT: &str = "quit";

pub fn create(app: &App) -> tauri::Result<()> {
    let quit = MenuItem::with_id(app, QUIT, text("tray.quit"), true, None::<&str>)?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().expect("falta el ícono").clone())
        .tooltip(text("app.name"))
        .menu(&Menu::with_items(app, &[&quit])?)
        .on_menu_event(|app, event| {
            if event.id() == QUIT {
                app.exit(0);
            }
        })
        .build(app)?;
    Ok(())
}
