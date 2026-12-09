use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Wry};

use crate::i18n::text;
use crate::{bar, main_window, updater};

const ID: &str = "nexus";
const OPEN: &str = "open";
const UPDATE: &str = "update";
const QUIT: &str = "quit";

/// Left click opens the bar (RF-01); the menu is on the right click.
pub fn create(app: &App) -> tauri::Result<()> {
    TrayIconBuilder::with_id(ID)
        .icon(app.default_window_icon().expect("missing icon").clone())
        .tooltip(text("app.name"))
        .menu(&menu(app.handle())?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => main_window::open(app),
            UPDATE => updater::install_in_background(app),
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

/// After the language changes or an update turns up (RNF-14).
pub fn refresh(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(ID) else {
        return;
    };
    let refreshed = menu(app)
        .and_then(|menu| tray.set_menu(Some(menu)))
        .and_then(|()| tray.set_tooltip(Some(text("app.name"))));
    if let Err(e) = refreshed {
        log::warn!("tray menu not refreshed: {e}");
    }
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(
        app,
        OPEN,
        text("app.open"),
        true,
        None::<&str>,
    )?)?;
    if let Some(version) = updater::pending_version(app) {
        let label = text("app.update").replace("{{version}}", &version);
        menu.append(&MenuItem::with_id(app, UPDATE, label, true, None::<&str>)?)?;
    }
    menu.append(&MenuItem::with_id(
        app,
        QUIT,
        text("app.quit"),
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}
