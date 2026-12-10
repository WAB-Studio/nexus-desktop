//! The Windows 11 look (RNF-13): Mica and Acrylic backdrops and the system accent color.

use serde::Serialize;
use tauri::WebviewWindow;
use window_vibrancy::{apply_acrylic, apply_mica, clear_mica};
use windows::Foundation::TypedEventHandler;
use windows::UI::Color;
use windows::UI::ViewManagement::{UIColorType, UISettings};

/// Acrylic behind the bar. `false` where Windows has no Mica (Windows 10): then no window has a backdrop and
/// each paints its own background.
pub fn apply_bar_backdrop(bar: &WebviewWindow) -> bool {
    // The main window is created later (RNF-02): `window-vibrancy` refusing Mica on the bar says it would
    // refuse it there too.
    if let Err(e) = apply_mica(bar, None) {
        log::info!("no Mica: {e}");
        return false;
    }
    let _ = clear_mica(bar);
    if let Err(e) = apply_acrylic(bar, None) {
        log::warn!("no Acrylic: {e}");
        return false;
    }
    true
}

/// Mica behind the main window, once `apply_bar_backdrop` found a backdrop.
pub fn apply_main_backdrop(main: &WebviewWindow) {
    if let Err(e) = apply_mica(main, None) {
        log::warn!("no Mica on the main window: {e}");
    }
}

/// The Windows accent as `#rrggbb`, in the shades Fluent uses for each theme.
#[derive(Clone, Serialize)]
pub struct Accent {
    light: String,
    dark: String,
}

pub fn accent() -> Option<Accent> {
    let read = || -> windows::core::Result<Accent> {
        let settings = UISettings::new()?;
        Ok(Accent {
            light: hex(settings.GetColorValue(UIColorType::AccentDark1)?),
            dark: hex(settings.GetColorValue(UIColorType::AccentLight2)?),
        })
    };
    read()
        .inspect_err(|e| log::warn!("Windows accent not read: {e}"))
        .ok()
}

fn hex(Color { R, G, B, .. }: Color) -> String {
    format!("#{R:02x}{G:02x}{B:02x}")
}

/// Calls `on_change` whenever the person changes the Windows colors, while it lives.
pub struct AccentWatch {
    _settings: UISettings,
}

pub fn watch_accent(on_change: impl Fn() + Send + 'static) -> Option<AccentWatch> {
    let watch = || -> windows::core::Result<AccentWatch> {
        let settings = UISettings::new()?;
        settings.ColorValuesChanged(&TypedEventHandler::new(move |_, _| {
            on_change();
            Ok(())
        }))?;
        Ok(AccentWatch {
            _settings: settings,
        })
    };
    watch()
        .inspect_err(|e| log::warn!("Windows accent not followed: {e}"))
        .ok()
}
