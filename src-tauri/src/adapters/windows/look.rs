//! The Windows 11 look (RNF-13): Mica and Acrylic backdrops.

use tauri::WebviewWindow;
use window_vibrancy::{apply_acrylic, apply_mica, clear_mica};

/// Acrylic behind the bar. `false` where Windows has no Mica (Windows 10): then no window has a backdrop and
/// each paints its own background.
pub fn apply_bar_backdrop(bar: &WebviewWindow) -> bool {
    // The main window is created later (RNF-02): `window-vibrancy` refusing Mica on the bar says it would
    // refuse it there too.
    if let Err(e) = apply_mica(bar, None) {
        log::info!("no Mica: {e}");
        return false;
    }
    // Only so acrylic can be tried next; a failed clear shows as acrylic failing below.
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
