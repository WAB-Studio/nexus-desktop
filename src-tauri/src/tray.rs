use std::sync::{Mutex, PoisonError};
use tauri::image::Image;
use tauri::menu::PredefinedMenuItem;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, Runtime, Wry};

use crate::i18n::text;
use crate::{main_window, modules, updater};

const ID: &str = "nexus";
const OPEN: &str = "open";
const UPDATE: &str = "update";
const QUIT: &str = "quit";

/// Left click opens the main window (RF-07); the menu is on the right click. The bar opens only with its
/// shortcut (RF-01).
pub fn create(app: &App) -> tauri::Result<()> {
    app.manage(StatusLines::default());
    let mut builder = TrayIconBuilder::with_id(ID);
    match app.default_window_icon() {
        Some(icon) => builder = builder.icon(icon.clone()),
        None => log::error!("tray icon missing from the bundle"),
    }
    builder
        .tooltip(text("app.name"))
        .menu(&menu(app.handle())?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => main_window::open(app),
            UPDATE => updater::install_in_background(app),
            QUIT => {
                modules::studyaid::server::stop_on_exit(app);
                app.exit(0)
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                main_window::open(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/// Status lines modules put on top of the menu (TimeLog, RF-24), kept so a rebuilt menu shows them again.
#[derive(Default)]
struct StatusLines(Mutex<Vec<MenuItem<Wry>>>);

/// The module keeps `lines` and updates them with `set_text`.
pub fn add_status_lines(app: &AppHandle, lines: &[&MenuItem<Wry>]) {
    let state = app.state::<StatusLines>();
    state
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .extend(lines.iter().map(|&line| line.clone()));
    refresh(app);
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
    let lines = app
        .state::<StatusLines>()
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone();
    if !lines.is_empty() {
        for line in &lines {
            menu.append(line)?;
        }
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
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

/// RNF-07: while the test MCP is on, the icon carries a red dot and the tooltip says so.
pub fn set_testing<R: Runtime>(app: &AppHandle<R>, on: bool) {
    let (Some(tray), Some(icon)) = (app.tray_by_id(ID), app.default_window_icon()) else {
        return;
    };
    let (icon, tooltip) = if on {
        (with_dot(icon), text("testing.tray"))
    } else {
        (icon.clone(), text("app.name"))
    };
    let _ = tray.set_icon(Some(icon));
    let _ = tray.set_tooltip(Some(tooltip));
}

fn with_dot(icon: &Image) -> Image<'static> {
    let (width, height) = (icon.width() as i64, icon.height() as i64);
    let radius = width.min(height) / 4;
    let (cx, cy) = (width - radius, height - radius);
    let mut rgba = icon.rgba().to_vec();
    for (i, pixel) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let (x, y) = (i as i64 % width, i as i64 / width);
        if (x - cx).pow(2) + (y - cy).pow(2) <= radius.pow(2) {
            // The danger red of `tokens.css` (light theme).
            *pixel = [0xc4, 0x2b, 0x1c, 0xff];
        }
    }
    Image::new_owned(rgba, icon.width(), icon.height())
}
