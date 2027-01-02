//! The tray's menu as the redesign draws it (RF-07, RF-24, RF-28, RF-47): a small frameless window by the tray icon,
//! made on the first right click and then only shown or hidden. It closes when it loses the focus or on Esc. If it
//! can't be made, the tray goes back to the native menu (`tray::use_native_menu`).

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use crate::core::background::JobState;
use crate::i18n::text;
use crate::settings::SettingsState;
use crate::{bar, tray, updater};

pub const LABEL: &str = "tray-menu";
/// The menu is shown again: the page reads its state anew and puts the keyboard on its first row.
const SHOWN: &str = "tray-menu-shown";
/// The design's 280 px menu inside the page's margin, which leaves room for its shadow.
const WIDTH: f64 = 304.0;
/// Until the page reports its own height (`fit`).
const HEIGHT: f64 = 320.0;
/// A right click on the icon while the menu is open first takes the focus from it, which hides it: that same click
/// must not open it again.
const REOPEN_AFTER: Duration = Duration::from_millis(300);

/// Where the icon was clicked, the corner the menu opens from, and when the menu last hid.
#[derive(Default)]
struct Placement(Mutex<(Option<PhysicalPosition<f64>>, Option<Instant>)>);

/// What the menu shows; the recording's time comes from the Meetings events (`meetings_now`).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayMenuView {
    version: String,
    /// Items the background jobs still wait to send (RF-39); none and nothing failing is "All synced".
    pending: usize,
    failing: bool,
    /// RF-64: everything waits for the terms to be accepted.
    paused: bool,
    /// The bar's shortcut (RF-01), as saved: `Ctrl+Alt+Space`.
    shortcut: String,
    /// RF-47: notifications are muted, so the menu offers to end it.
    muted: bool,
    /// RF-59: Focus mode is on.
    focus: bool,
    /// RF-24: TimeLog's lines.
    lines: Vec<String>,
    /// An update ready to install, and whether it waits for what is under way (RNF-14).
    update: Option<(String, bool)>,
}

pub fn view(app: &AppHandle) -> TrayMenuView {
    let jobs = crate::commands::sync::list(app);
    let state = tray::menu_state(app);
    TrayMenuView {
        version: app.package_info().version.to_string(),
        pending: jobs.iter().map(|job| job.pending).sum(),
        failing: jobs.iter().any(|job| job.state == JobState::Failing),
        paused: !crate::settings::consented(app),
        shortcut: app
            .state::<SettingsState>()
            .get()
            .shortcut
            .unwrap_or_else(|| bar::DEFAULT_SHORTCUT.into()),
        muted: state.muted,
        focus: crate::modules::focus::runtime::is_on(app),
        lines: state.lines,
        update: updater::ready(app).map(|version| (version, updater::under_way(app).is_some())),
    }
}

/// A right click on the icon at `at` (physical pixels): opens the menu there, or closes it if it is open.
pub fn toggle(app: &AppHandle, at: PhysicalPosition<f64>) -> tauri::Result<()> {
    let placement = app.state::<Placement>();
    {
        let mut placement = placement.0.lock().unwrap();
        if placement.1.is_some_and(|hid| hid.elapsed() < REOPEN_AFTER) {
            return Ok(());
        }
        placement.0 = Some(at);
    }
    match app.get_webview_window(LABEL) {
        Some(window) if window.is_visible()? => hide(app),
        Some(window) => show(&window),
        None => create(app),
    }
}

pub fn setup(app: &tauri::App) {
    app.manage(Placement::default());
}

pub fn hide(app: &AppHandle) -> tauri::Result<()> {
    match app.get_webview_window(LABEL) {
        Some(window) => window.hide(),
        None => Ok(()),
    }
}

/// The page's own height (logical): the window takes it and stays by the icon.
pub fn fit(app: &AppHandle, height: f64) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(LABEL) else {
        return Ok(());
    };
    window.set_size(LogicalSize::new(WIDTH, height.max(1.0)))?;
    place(&window)
}

/// Hidden until its page has loaded, so it never shows blank; then shown like every later time.
fn create(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("tray-menu.html".into()))
        .title(text("app.name"))
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Finished
                && let Err(e) = show(&window)
            {
                log::warn!("tray menu not shown: {e}");
            }
        })
        .build()?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Focused(false) = event {
            handle.state::<Placement>().0.lock().unwrap().1 = Some(Instant::now());
            if let Err(e) = hide(&handle) {
                log::warn!("tray menu not hidden: {e}");
            }
        }
    });
    Ok(())
}

fn show(window: &WebviewWindow) -> tauri::Result<()> {
    place(window)?;
    window.show()?;
    window.set_focus()?;
    window.emit_to(LABEL, SHOWN, ())
}

/// Its bottom right corner at the click, as Windows opens a tray menu, kept inside the work area of that display.
fn place(window: &WebviewWindow) -> tauri::Result<()> {
    let app = window.app_handle();
    let Some(at) = app.state::<Placement>().0.lock().unwrap().0 else {
        return Ok(());
    };
    let Some(monitor) = app
        .monitor_from_point(at.x, at.y)?
        .or(app.primary_monitor()?)
    else {
        return Ok(());
    };
    let area = monitor.work_area();
    let size = window.outer_size()?;
    let (width, height) = (f64::from(size.width), f64::from(size.height));
    let (left, top) = (f64::from(area.position.x), f64::from(area.position.y));
    let right = left + f64::from(area.size.width);
    let bottom = top + f64::from(area.size.height);
    let x = (at.x - width).clamp(left, (right - width).max(left));
    let y = (at.y - height).clamp(top, (bottom - height).max(top));
    window.set_position(PhysicalPosition::new(x, y))
}
