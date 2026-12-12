//! The Windows 11 look (RNF-13): backdrops behind the main window and the bar.

use tauri::{App, AppHandle, Manager, WebviewWindow};

use crate::adapters::windows::look;
use crate::bar;

pub struct Look {
    /// The main window and the bar have Mica and Acrylic behind a transparent page.
    pub backdrop: bool,
}

/// After the bar exists.
pub fn setup(app: &App) {
    let bar = app
        .get_webview_window(bar::LABEL)
        .expect("the bar is created before the look");
    app.manage(Look {
        backdrop: look::apply_bar_backdrop(&bar),
    });
}

/// The main window is created when opened (RNF-02), so it gets its Mica then.
pub fn dress_main(app: &AppHandle, main: &WebviewWindow) {
    if app.state::<Look>().backdrop {
        look::apply_main_backdrop(main);
    }
}
