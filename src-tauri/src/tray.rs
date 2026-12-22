use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use tauri::image::Image;
use tauri::menu::PredefinedMenuItem;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, Runtime, Wry};

use crate::core::notifications::Mute;
use crate::i18n::text;
use crate::notifications::MuteFor;
use crate::updater::Waits;
use crate::{bar, main_window, modules, notifications, settings, tray_menu, updater};

const ID: &str = "nexus";
const OPEN: &str = "open";
const BAR: &str = "bar";
const SETTINGS: &str = "settings";
const UPDATE: &str = "update";
const QUIT: &str = "quit";
const STOP_RECORDING: &str = "stop-recording";
const UNMUTE: &str = "unmute";
const FOCUS: &str = "focus";
/// RF-47: "Mute notifications" for each length.
const MUTE_LENGTHS: [(&str, MuteFor, &str); 3] = [
    ("mute-hour", MuteFor::Hour, "notifications.mute.hour"),
    (
        "mute-tomorrow",
        MuteFor::UntilTomorrow,
        "notifications.mute.tomorrow",
    ),
    (
        "mute-until-on",
        MuteFor::UntilOn,
        "notifications.mute.untilOn",
    ),
];

/// The native menu replaces the redesign's (`tray_menu`) only if that one couldn't be made.
static NATIVE_MENU: AtomicBool = AtomicBool::new(false);

/// Left click opens the main window (RF-07); the menu is on the right click. The bar opens only with its
/// shortcut (RF-01).
pub fn create(app: &App) -> tauri::Result<()> {
    app.manage(StatusLines::default());
    app.manage(Badges::default());
    tray_menu::setup(app);
    let mut builder = TrayIconBuilder::with_id(ID);
    match app.default_window_icon() {
        Some(icon) => builder = builder.icon(icon.clone()),
        None => log::error!("tray icon missing from the bundle"),
    }
    builder
        .tooltip(text("app.name"))
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| act(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click {
                button,
                button_state: MouseButtonState::Up,
                position,
                ..
            } = event
            else {
                return;
            };
            let app = tray.app_handle();
            match button {
                MouseButton::Left => main_window::open(app),
                MouseButton::Right if !NATIVE_MENU.load(Ordering::Relaxed) => {
                    if let Err(e) = tray_menu::toggle(app, position) {
                        log::error!("tray menu not shown, the native one takes over: {e}");
                        use_native_menu(app);
                    }
                }
                _ => {}
            }
        })
        .build(app)?;
    Ok(())
}

/// From the next right click on, Windows' own menu with the same entries.
fn use_native_menu(app: &AppHandle) {
    NATIVE_MENU.store(true, Ordering::Relaxed);
    refresh(app);
}

/// A menu entry, from the native menu or the redesign's (`commands::tray`).
pub fn act(app: &AppHandle, id: &str) {
    match id {
        OPEN => main_window::open(app),
        BAR => bar::show(app),
        SETTINGS => main_window::open_view(app, "settings"),
        UPDATE => updater::install_in_background(app),
        STOP_RECORDING => {
            // Off the main thread: stopping waits for the recorder and closes the prompt window.
            let app = app.clone();
            std::thread::spawn(move || modules::meetings::runtime::stop_recordings(&app));
        }
        UNMUTE => notifications::unmute(app),
        FOCUS => {
            let on = !modules::focus::runtime::is_on(app);
            if let Err(e) = modules::focus::runtime::set(app, on) {
                log::warn!("focus mode not saved: {e}");
            }
        }
        QUIT => app.exit(0),
        id => match MUTE_LENGTHS.iter().find(|(item, ..)| *item == id) {
            Some((_, length, _)) => notifications::mute(app, *length),
            None => log::warn!("unknown tray menu entry: {id}"),
        },
    }
}

/// What the redesign's menu needs from the tray's state.
pub struct MenuState {
    pub recording: bool,
    pub muted: bool,
    pub lines: Vec<String>,
}

pub fn menu_state(app: &AppHandle) -> MenuState {
    let badge = app.state::<Badges>();
    let badge = badge.0.lock().unwrap_or_else(PoisonError::into_inner);
    let lines = app.state::<StatusLines>();
    let lines = lines.0.lock().unwrap_or_else(PoisonError::into_inner);
    MenuState {
        recording: badge.recording.is_some(),
        muted: badge.muted.is_some(),
        lines: lines.iter().filter_map(|line| line.text().ok()).collect(),
    }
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

/// After the language changes, the terms are accepted (RF-64), an update turns up (RNF-14) or what it waits for begins or
/// ends. The redesign's menu reads its state when it opens.
pub fn refresh(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(ID) else {
        return;
    };
    if NATIVE_MENU.load(Ordering::Relaxed)
        && let Err(e) = menu(app).and_then(|menu| tray.set_menu(Some(menu)))
    {
        log::warn!("tray menu not refreshed: {e}");
    }
    show_badges(app);
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    if !settings::consented(app) {
        let paused = MenuItem::new(app, text("tray.terms"), false, None::<&str>)?;
        menu.append(&paused)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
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
    if app.state::<Badges>().0.lock().unwrap().muted.is_some() {
        menu.append(&MenuItem::with_id(
            app,
            UNMUTE,
            text("notifications.mute.end"),
            true,
            None::<&str>,
        )?)?;
    } else {
        let lengths = Submenu::new(app, text("notifications.mute.name"), true)?;
        for (id, _, key) in MUTE_LENGTHS {
            lengths.append(&MenuItem::with_id(app, id, text(key), true, None::<&str>)?)?;
        }
        menu.append(&lengths)?;
    }
    // RF-59: Focus mode's switch.
    menu.append(&CheckMenuItem::with_id(
        app,
        FOCUS,
        text("focus.name"),
        true,
        modules::focus::runtime::is_on(app),
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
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
    if let Some((version, waits)) = updater::pending(app, recording) {
        // RF-28, RF-34: one that waits says for what and can't be clicked.
        let key = match waits {
            Some(Waits::Meeting) => "app.updateAfterMeeting",
            Some(Waits::Study) => "app.updateAfterStudy",
            None => "app.update",
        };
        let label = text(key).replace("{{version}}", &version);
        menu.append(&MenuItem::with_id(
            app,
            UPDATE,
            label,
            waits.is_none(),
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
    /// RF-47: `Some` while notifications are muted.
    muted: Option<Mute>,
}

/// RNF-07: while the test MCP is on, the icon carries a red dot and the tooltip says so.
pub fn set_testing<R: Runtime>(app: &AppHandle<R>, on: bool) {
    let Some(badges) = app.try_state::<Badges>() else {
        return;
    };
    badges.0.lock().unwrap().testing = on;
    show_badges(app);
}

/// RF-47: while muted, the icon carries an amber dot, the tooltip says until when and the menu ends it.
pub fn set_muted(app: &AppHandle, muted: Option<Mute>) {
    let Some(badges) = app.try_state::<Badges>() else {
        return;
    };
    badges.0.lock().unwrap().muted = muted;
    refresh(app);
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
        // A tooltip not changed keeps the last one until the next change.
        // Never under the lock: off the main thread a tray call waits for it, and the main thread may be
        // waiting for this lock (a minimize, the tray menu), which hung the window mid-recording.
        let consented = settings::consented(app);
        let tip = tooltip(&badges.0.lock().unwrap(), consented);
        let _ = tray.set_tooltip(Some(tip));
    }
}

fn tooltip(badge: &Badge, consented: bool) -> String {
    if !consented {
        return text("tray.terms");
    }
    match (&badge.recording, badge.muted, badge.testing) {
        (Some(meetings), ..) => text("meetings.tray.recording").replace("{{meetings}}", meetings),
        (None, Some(Mute::Until(ms)), _) => {
            text("notifications.tray.until").replace("{{time}}", &clock(ms))
        }
        (None, Some(Mute::UntilOn), _) => text("notifications.tray.untilOn"),
        (None, None, true) => text("testing.tray"),
        (None, None, false) => text("app.name"),
    }
}

fn clock(ms: u64) -> String {
    let at = std::time::UNIX_EPOCH + std::time::Duration::from_millis(ms);
    chrono::DateTime::<chrono::Local>::from(at)
        .format("%H:%M")
        .to_string()
}

fn show_badges<R: Runtime>(app: &AppHandle<R>) {
    let (Some(tray), Some(icon), Some(badges)) = (
        app.tray_by_id(ID),
        app.default_window_icon(),
        app.try_state::<Badges>(),
    ) else {
        return;
    };
    let consented = settings::consented(app);
    let (icon, tip) = {
        let badge = badges.0.lock().unwrap();
        let mut icon = icon.clone();
        if badge.testing || badge.recording.is_some() {
            // The danger red of `tokens.css` (light theme), bottom right.
            icon = with_dot(&icon, Corner::BottomRight, [0xc4, 0x2b, 0x1c, 0xff]);
        }
        if badge.muted.is_some() {
            // The warning amber of `tokens.css` (light theme), top left: beside a recording's dot, not over it.
            icon = with_dot(&icon, Corner::TopLeft, [0x8a, 0x5a, 0x12, 0xff]);
        }
        (icon, tooltip(&badge, consented))
    };
    // The lock is let go first, as in `set_recording`.
    if let Err(e) = tray.set_icon(Some(icon)) {
        log::warn!("tray icon not updated: {e}");
    }
    // A tooltip not changed keeps the last one until the next change.
    let _ = tray.set_tooltip(Some(tip));
}

enum Corner {
    TopLeft,
    BottomRight,
}

fn with_dot(icon: &Image, corner: Corner, color: [u8; 4]) -> Image<'static> {
    let (width, height) = (icon.width() as i64, icon.height() as i64);
    let radius = width.min(height) / 4;
    let (cx, cy) = match corner {
        Corner::TopLeft => (radius, radius),
        Corner::BottomRight => (width - radius, height - radius),
    };
    let mut rgba = icon.rgba().to_vec();
    for (i, pixel) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let (x, y) = (i as i64 % width, i as i64 / width);
        if (x - cx).pow(2) + (y - cy).pow(2) <= radius.pow(2) {
            *pixel = color;
        }
    }
    Image::new_owned(rgba, icon.width(), icon.height())
}
