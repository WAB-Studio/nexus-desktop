use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Runtime};

use crate::i18n::text;
use crate::{bar, main_window};

const TRAY: &str = "nexus";
const OPEN: &str = "open";
const QUIT: &str = "quit";

/// Left click opens the bar (RF-01); the menu is on the right click.
pub fn create(app: &App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, OPEN, text("app.open"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, text("app.quit"), true, None::<&str>)?;
    TrayIconBuilder::with_id(TRAY)
        .icon(app.default_window_icon().expect("missing icon").clone())
        .tooltip(text("app.name"))
        .menu(&Menu::with_items(app, &[&open, &quit])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => main_window::open(app),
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
                bar::show(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/// RNF-07: while the test MCP is on, the icon carries a red dot and the tooltip says so.
pub fn set_testing<R: Runtime>(app: &AppHandle<R>, on: bool) {
    let (Some(tray), Some(icon)) = (app.tray_by_id(TRAY), app.default_window_icon()) else {
        return;
    };
    let (icon, tooltip) = if on {
        (with_dot(icon), text("testing.tray"))
    } else {
        (icon.clone(), text("app.name"))
    };
    let _ = tray.set_icon(Some(icon));
    let _ = tray.set_tooltip(Some(tooltip));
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
