//! RF-63: each app's website keeps its own zoom across app switches and restarts. WebView2 zooms on Ctrl +/− and
//! Ctrl+wheel by itself; Nexus turns each change into a 10 % step, sets it as the webview's zoom (WebView2 keeps a
//! zoom the person made only for the page on screen), saves it and tells the window.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Webview};

use crate::adapters::windows::webview_zoom;
use crate::core::zoom;
use crate::settings::{SettingsError, SettingsState};

/// To the main window, `{ module, percent }`, when an app's zoom changed.
const WEB_ZOOM: &str = "web-zoom";

#[derive(Clone, Serialize)]
struct Zoomed {
    module: String,
    percent: u32,
}

pub fn percent(app: &AppHandle, module: &str) -> u32 {
    app.state::<SettingsState>().get().zoom_of(module)
}

/// Opens `webview` (the module's website) at `module`'s saved zoom and follows the person's zooming
/// from then on.
pub fn follow(app: &AppHandle, webview: &Webview, module: &str) -> tauri::Result<()> {
    webview.set_zoom(factor(percent(app, module)))?;
    let label = format!("{}{module}", crate::main_window::WEB);
    let (handle, module) = (app.clone(), module.to_string());
    webview_zoom::on_changed(webview, move |native| {
        let current = percent(&handle, &module);
        // Not the echo of Nexus's own `set_zoom`.
        if (native - factor(current)).abs() < 0.001 {
            return;
        }
        let next = zoom::follow(current, native);
        apply(&handle, &label, next);
        if let Err(e) = set(&handle, &module, next) {
            log::warn!("{module}'s zoom not saved: {e}");
        }
    })
}

/// "Reset": back to 100 %.
pub fn reset(app: &AppHandle, module: &str, label: &str) -> Result<(), SettingsError> {
    apply(app, label, zoom::DEFAULT);
    set(app, module, zoom::DEFAULT)
}

/// For a view of Nexus: it is the window that zooms, when it is told (`ui/studyaid/zoom.ts`).
pub fn step(app: &AppHandle, module: &str, closer: bool) -> Result<(), SettingsError> {
    set(app, module, zoom::step(percent(app, module), closer))
}

fn set(app: &AppHandle, module: &str, percent: u32) -> Result<(), SettingsError> {
    let settings = app.state::<SettingsState>();
    if settings.get().zoom_of(module) == percent {
        return Ok(());
    }
    settings.update(|s| s.set_web_zoom(module, percent))?;
    let event = Zoomed {
        module: module.to_string(),
        percent,
    };
    if let Err(e) = app.emit_to(crate::main_window::LABEL, WEB_ZOOM, event) {
        log::warn!("zoom not sent to the window: {e}");
    }
    Ok(())
}

/// On the webview `label`, if open.
pub fn apply(app: &AppHandle, label: &str, percent: u32) {
    // Off WebView2's zoom event, like the focus change in `main_window::focus_sidebar`.
    let (app, label) = (app.clone(), label.to_string());
    tauri::async_runtime::spawn(async move {
        if let Some(webview) = app.get_webview(&label)
            && let Err(e) = webview.set_zoom(factor(percent))
        {
            log::warn!("website zoom not set: {e}");
        }
    });
}

fn factor(percent: u32) -> f64 {
    f64::from(percent) / 100.0
}
