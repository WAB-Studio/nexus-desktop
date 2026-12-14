//! Quick bar (RF-01). The window is created hidden at startup and afterwards only shown or hidden,
//! so the shortcut doesn't wait for a webview to load (RNF-01).

use std::sync::Mutex;

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use crate::adapters::windows::tool_window;
use crate::i18n::text;

pub const LABEL: &str = "bar";
/// Until the person picks another in Settings (RF-40).
pub const DEFAULT_SHORTCUT: &str = "Ctrl+Alt+Space";
const WIDTH: f64 = 640.0;
/// Only the input; the UI resizes the window to fit the card.
const HEIGHT: f64 = 56.0;
/// Hands the bar a phrase to interpret as if typed: `{ text, module }`, `module` null for any.
pub const PHRASE: &str = "bar-phrase";
/// The bar was shown: the shortcut on a bar already open and focused brings no focus event, so the UI puts the
/// keyboard back in the input on this one.
const SHOWN: &str = "bar-shown";

/// The shortcut that opens the bar, if the OS accepted it.
struct Registered(Mutex<Option<Shortcut>>);

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum ShortcutError {
    #[error("invalid shortcut: {0}")]
    InvalidShortcut(String),
    /// Usually another app already owns the combination.
    #[error("shortcut not registered: {0}")]
    ShortcutUnavailable(String),
}

/// `shortcut`: the one saved in Settings, if any.
pub fn setup(app: &App, shortcut: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
    let bar = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("bar.html".into()))
        .title(text("app.name"))
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        // Acrylic shows through (`look.rs`).
        .transparent(true)
        .visible(false)
        .build()?;
    tool_window::without_system_menu(&bar);
    bar.on_window_event(move |event| {
        if let WindowEvent::Focused(focused) = event {
            // A bar shown without the focus gets no Esc and no blur: the log tells it apart.
            log::info!(
                "bar: {}",
                if *focused {
                    "focused"
                } else {
                    "lost the focus"
                }
            );
        }
    });
    app.manage(Registered(Mutex::new(None)));
    let shortcut = shortcut.unwrap_or(DEFAULT_SHORTCUT);
    if let Err(e) = set_shortcut(app.handle(), shortcut, || Ok::<_, ShortcutError>(())) {
        // Not fatal: Settings can choose another combination.
        log::warn!("{e}");
    }
    Ok(())
}

/// Replaces the bar's shortcut and then `save`s it. The new one is registered first; if that, unregistering the old
/// one or `save` fails, the old one stays registered (and saved) and the error comes back.
pub fn set_shortcut<E: From<ShortcutError>>(
    app: &AppHandle,
    accelerator: &str,
    save: impl FnOnce() -> Result<(), E>,
) -> Result<(), E> {
    let shortcut: Shortcut = accelerator
        .parse()
        .map_err(|_| ShortcutError::InvalidShortcut(accelerator.to_string()))?;
    let registered = app.state::<Registered>();
    let mut current = registered.0.lock().unwrap();
    if *current == Some(shortcut) {
        return save();
    }
    let shortcuts = app.global_shortcut();
    shortcuts
        .on_shortcut(shortcut, on_shortcut)
        .map_err(|e| ShortcutError::ShortcutUnavailable(format!("{accelerator}: {e}")))?;
    if let Some(old) = *current
        && let Err(e) = shortcuts.unregister(old)
    {
        let _ = shortcuts.unregister(shortcut);
        return Err(ShortcutError::ShortcutUnavailable(e.to_string()).into());
    }
    if let Err(e) = save() {
        let _ = shortcuts.unregister(shortcut);
        if let Some(old) = *current
            && let Err(e) = shortcuts.on_shortcut(old, on_shortcut)
        {
            log::warn!("bar shortcut not restored: {e}");
        }
        return Err(e);
    }
    *current = Some(shortcut);
    Ok(())
}

pub fn show(app: &AppHandle) {
    let bar = app
        .get_webview_window(LABEL)
        .expect("the bar window lives as long as the app");
    // RF-57: the screen as it is before the bar covers part of it, in case Claude needs to look at it. RF-71: the
    // window the person was in, which "minimize this" or a typed reply means.
    if !bar.is_visible().unwrap_or(false) {
        crate::adapters::windows::window_control::remember_front();
        crate::screen::grab(app);
    }
    on_cursor_monitor(app, &bar);
    log::info!("bar: opened");
    if let Err(e) = bar.center().and(bar.show()).and(bar.set_focus()) {
        log::warn!("bar not shown: {e}");
    }
    if let Err(e) = app.emit_to(LABEL, SHOWN, ()) {
        log::warn!("bar not told it was shown: {e}");
    }
}

/// RF-01: shows the bar where it was (dragged or centered) without taking the focus.
pub fn show_inactive(app: &AppHandle) {
    let bar = app
        .get_webview_window(LABEL)
        .expect("the bar window lives as long as the app");
    if let Err(e) = tool_window::show_inactive(&bar) {
        log::warn!("bar not shown: {e}");
    }
}

/// The bar closing: hidden however it was shown (`show_inactive` goes around tao's own hide).
pub fn hide(app: &AppHandle) {
    if let Some(bar) = app.get_webview_window(LABEL)
        && let Err(e) = tool_window::hide(&bar)
    {
        log::warn!("bar not hidden: {e}");
    }
}

/// `center` uses the monitor the bar was last on, which may be unplugged or another screen than the one in use:
/// the bar moves first onto the monitor under the cursor, so it takes that monitor's scale before centering.
fn on_cursor_monitor(app: &AppHandle, bar: &tauri::WebviewWindow) {
    let monitor = app
        .cursor_position()
        .and_then(|cursor| app.monitor_from_point(cursor.x, cursor.y));
    if let Ok(Some(monitor)) = monitor
        && let Err(e) = bar.set_position(monitor.work_area().position)
    {
        log::warn!("bar not moved to the cursor's monitor: {e}");
    }
}

fn on_shortcut(app: &AppHandle, _: &Shortcut, event: ShortcutEvent) {
    if event.state == ShortcutState::Pressed {
        show(app);
    }
}

#[derive(Clone, Serialize)]
struct Phrase<'a> {
    text: &'a str,
    module: Option<&'a str>,
}

/// Shows the bar and has it interpret `text`, for `module` if given (RF-26: the word selected in another app).
pub fn ask(app: &AppHandle, text: &str, module: Option<&str>) {
    show(app);
    if let Err(e) = app.emit_to(LABEL, PHRASE, Phrase { text, module }) {
        log::warn!("phrase not sent to the bar: {e}");
    }
}
