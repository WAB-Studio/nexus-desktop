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
const STOP_RECORDING: &str = "stop-recording";

/// Left click opens the main window (RF-07); the menu is on the right click. The bar opens only with its
/// shortcut (RF-01).
pub fn create(app: &App) -> tauri::Result<()> {
    app.manage(StatusLines::default());
    app.manage(Badges::default());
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
            STOP_RECORDING => {
                // Off the main thread: stopping waits for the recorder and closes the prompt window.
                let app = app.clone();
                std::thread::spawn(move || modules::meetings::runtime::stop_recordings(&app));
            }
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
    if let Err(e) = menu(app).and_then(|menu| tray.set_menu(Some(menu))) {
        log::warn!("tray menu not refreshed: {e}");
    }
    show_badges(app);
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    let recording = app
        .state::<Badges>()
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .recording
        .is_some();
    if recording {
        menu.append(&MenuItem::with_id(
            app,
            STOP_RECORDING,
            text("meetings.tray.stop"),
            true,
            None::<&str>,
        )?)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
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
        // RF-28: while a meeting records, the update says it waits and can't be clicked.
        let (key, enabled) = match recording {
            true => ("app.updateAfterMeeting", false),
            false => ("app.update", true),
        };
        let label = text(key).replace("{{version}}", &version);
        menu.append(&MenuItem::with_id(
            app,
            UPDATE,
            label,
            enabled,
            None::<&str>,
        )?)?;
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

/// What the icon and tooltip add to Nexus's name: the test MCP (RNF-07) and the recordings (RF-28).
#[derive(Default)]
struct Badges(Mutex<Badge>);

#[derive(Default)]
struct Badge {
    testing: bool,
    /// `Zoom — 12:31`, while something records.
    recording: Option<String>,
}

/// RNF-07: while the test MCP is on, the icon carries a red dot and the tooltip says so.
pub fn set_testing<R: Runtime>(app: &AppHandle<R>, on: bool) {
    let Some(badges) = app.try_state::<Badges>() else {
        return;
    };
    badges.0.lock().unwrap().testing = on;
    show_badges(app);
}

/// RF-28: while meetings record, a red dot, the tooltip names them and the menu can stop them.
pub fn set_recording(app: &AppHandle, recording: Option<String>) {
    let Some(badges) = app.try_state::<Badges>() else {
        return;
    };
    let started_or_ended = {
        let mut badge = badges.0.lock().unwrap();
        if badge.recording == recording {
            return;
        }
        let started_or_ended = badge.recording.is_some() != recording.is_some();
        badge.recording = recording;
        started_or_ended
    };
    if started_or_ended {
        refresh(app); // the menu's "Stop recording" and the icon
    } else if let Some(tray) = app.tray_by_id(ID) {
        let _ = tray.set_tooltip(Some(tooltip(&badges.0.lock().unwrap())));
    }
}

fn tooltip(badge: &Badge) -> String {
    match (&badge.recording, badge.testing) {
        (Some(meetings), _) => text("meetings.tray.recording").replace("{{meetings}}", meetings),
        (None, true) => text("testing.tray"),
        (None, false) => text("app.name"),
    }
}

fn show_badges<R: Runtime>(app: &AppHandle<R>) {
    let (Some(tray), Some(icon), Some(badges)) = (
        app.tray_by_id(ID),
        app.default_window_icon(),
        app.try_state::<Badges>(),
    ) else {
        return;
    };
    let badge = badges.0.lock().unwrap();
    let icon = if badge.testing || badge.recording.is_some() {
        with_dot(icon)
    } else {
        icon.clone()
    };
    let _ = tray.set_icon(Some(icon));
    let _ = tray.set_tooltip(Some(tooltip(&badge)));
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
