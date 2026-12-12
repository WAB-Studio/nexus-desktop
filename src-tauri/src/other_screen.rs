//! RF-69: Windows shows its toasts on the main screen only, and they can't be moved. While a fullscreen game is on the
//! main screen, or a meeting records (the screen may be shared), a notification shows instead in Nexus's own small
//! window at the bottom right of another screen, for a few seconds. With one screen, and at any other time, it is
//! Windows' toast as always. It sits behind the RF-47 gate, so what is off or muted never gets here.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};

use crate::adapters::windows::{fullscreen, tool_window};
use crate::core::held_notifier::HeldNotifier;
use crate::i18n::text;
use crate::ports::{Notification, Notifier, PortError};

/// Each notice is its own window, `notice-<n>`; a newer one replaces it.
const LABEL_PREFIX: &str = "notice-";
/// Logical size: a 380 px card inside the page's margin, two lines of text at most.
const WIDTH: f64 = 404.0;
const HEIGHT: f64 = 140.0;
const MARGIN: f64 = 16.0;
const SHOWN_FOR: Duration = Duration::from_secs(6);

static NEXT: AtomicU64 = AtomicU64::new(0);

/// What the page reads as `window.__NEXUS_NOTICE__` (`ui/notice/Notice.tsx`).
#[derive(Serialize)]
struct Notice<'a> {
    title: &'a str,
    body: &'a str,
    /// A click does what the toast's body does: the notification's only action, if it has one.
    action: Option<&'a str>,
}

/// In front of Windows' toasts.
pub struct OtherScreenNotifier {
    inner: Arc<dyn Notifier>,
    app: AppHandle,
}

impl OtherScreenNotifier {
    pub fn new(inner: Arc<dyn Notifier>, app: AppHandle) -> Self {
        Self { inner, app }
    }
}

impl Notifier for OtherScreenNotifier {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        if let Some(why) = reason(&self.app)
            && let Some(monitor) = other_monitor(&self.app)
        {
            log::info!(
                "notification {} on another screen: {why}",
                notification.kind
            );
            show(&self.app, monitor, &notification);
            return Ok(());
        }
        log::info!("notification {} as a Windows toast", notification.kind);
        self.inner.notify(notification)
    }
}

/// Why the main screen won't do, if it won't.
fn reason(app: &AppHandle) -> Option<&'static str> {
    if fullscreen::on_primary_monitor() {
        return Some("a fullscreen game on the main screen");
    }
    // The meetings state feeds the held notifier on every tick (RF-37): it knows a recording is going on.
    app.try_state::<Arc<HeldNotifier>>()
        .filter(|held| held.holding())
        .map(|_| "a meeting is being recorded")
}

/// A screen that isn't the main one, if there is one.
pub fn other_monitor(app: &AppHandle) -> Option<Monitor> {
    let primary = app.primary_monitor().ok().flatten()?;
    app.available_monitors()
        .ok()?
        .into_iter()
        .find(|monitor| monitor.position() != primary.position())
}

fn show(app: &AppHandle, monitor: Monitor, notification: &Notification) {
    let action = match notification.actions.as_slice() {
        [only] => Some(only.id.as_str()),
        _ => None,
    };
    let notice = Notice {
        title: &notification.title,
        body: &notification.body,
        action,
    };
    let script = match serde_json::to_string(&notice) {
        Ok(json) => format!("window.__NEXUS_NOTICE__ = {json};"),
        Err(e) => {
            log::warn!("notice not shown on another screen: {e}");
            return;
        }
    };
    let label = format!("{LABEL_PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
    // Windows are created and destroyed on the main thread; notifications come from any thread.
    let handle = app.clone();
    let shown = app.run_on_main_thread(move || {
        close_all(&handle);
        match open(&handle, &label, &monitor, script) {
            Ok(()) => close_later(handle, label),
            Err(e) => log::warn!("notice not shown on another screen: {e}"),
        }
    });
    if let Err(e) = shown {
        log::warn!("notice not shown on another screen: {e}");
    }
}

/// Never focusable and shown without the focus, as the meeting prompt (`meetings::runtime::open_prompt`), so the game
/// keeps it; hidden until its page has loaded.
fn open(app: &AppHandle, label: &str, monitor: &Monitor, script: String) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("notice.html".into()))
        .title(text("app.name"))
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .initialization_script(script)
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Finished
                && let Err(e) = tool_window::show_inactive(&window)
            {
                log::warn!("notice not shown on another screen: {e}");
            }
        })
        .build()?;
    // In that screen's own pixels, as its scale may not be the main screen's. Moved again after the resize, in case
    // reaching another scale resized it.
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let right = area.position.x + area.size.width as i32;
    let bottom = area.position.y + area.size.height as i32;
    let at = PhysicalPosition::new(
        right - ((WIDTH + MARGIN) * scale) as i32,
        bottom - ((HEIGHT + MARGIN) * scale) as i32,
    );
    window.set_position(at)?;
    window.set_size(PhysicalSize::new(
        (WIDTH * scale) as u32,
        (HEIGHT * scale) as u32,
    ))?;
    window.set_position(at)
}

fn close_all(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(LABEL_PREFIX)
            && let Err(e) = window.destroy()
        {
            log::warn!("notice not closed: {e}");
        }
    }
}

fn close_later(app: AppHandle, label: String) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SHOWN_FOR).await;
        let handle = app.clone();
        let closed = app.run_on_main_thread(move || {
            if let Some(window) = handle.get_webview_window(&label)
                && let Err(e) = window.destroy()
            {
                log::warn!("notice not closed: {e}");
            }
        });
        if let Err(e) = closed {
            log::warn!("notice not closed: {e}");
        }
    });
}
