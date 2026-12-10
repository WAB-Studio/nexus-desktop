//! The Windows 11 look (RNF-13): backdrops behind the main window and the bar, and the Windows accent,
//! which every window follows through `appearance-changed`.

use tauri::{App, Manager};

use crate::adapters::windows::look::{self, AccentWatch};
use crate::{bar, main_window, settings};

pub struct Look {
    /// The main window and the bar have Mica and Acrylic behind a transparent page.
    pub backdrop: bool,
    _accent: Option<AccentWatch>,
}

/// After the bar exists.
pub fn setup(app: &App) {
    let main = app
        .get_window(main_window::LABEL)
        .expect("the main window is declared in tauri.conf.json");
    let bar = app
        .get_webview_window(bar::LABEL)
        .expect("the bar is created before the look");
    let handle = app.handle().clone();
    app.manage(Look {
        backdrop: look::apply_backdrops(&main, &bar),
        _accent: look::watch_accent(move || settings::emit_appearance(&handle)),
    });
}
