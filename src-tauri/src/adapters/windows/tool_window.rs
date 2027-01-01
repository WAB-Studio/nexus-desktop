//! The bar as a tool window with no system menu (RF-01): Alt+Space opened Windows' Move/Maximize/Close menu over
//! it, and Maximize broke its size. Without `WS_SYSMENU` there is no such menu, and without the maximize and
//! minimize boxes nothing can change its size but Nexus.

use tauri::WebviewWindow;
use windows::Win32::Foundation::{HWND, POINT};
use windows::Win32::Graphics::Gdi::{CreatePolygonRgn, DeleteObject, SetWindowRgn, WINDING};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GWL_STYLE, GetWindowLongPtrW, SW_HIDE, SW_SHOWNOACTIVATE, SetWindowLongPtrW,
    ShowWindow, WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_SYSMENU,
};

pub fn without_system_menu(window: &WebviewWindow) {
    let hwnd = match window.hwnd() {
        Ok(hwnd) => HWND(hwnd.0),
        Err(e) => {
            log::warn!("bar style not changed: {e}");
            return;
        }
    };
    let dropped = (WS_SYSMENU.0 | WS_MAXIMIZEBOX.0 | WS_MINIMIZEBOX.0) as isize;
    // SAFETY: plain Win32 calls on a window this process owns.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        SetWindowLongPtrW(hwnd, GWL_STYLE, style & !dropped);
        let extended = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, extended | WS_EX_TOOLWINDOW.0 as isize);
    }
}

/// Shows the window without taking the focus from the one in front (the meeting prompt over a call, RF-27):
/// `WebviewWindow::show` activates it.
pub fn show_inactive(window: &WebviewWindow) -> tauri::Result<()> {
    let hwnd = HWND(window.hwnd()?.0);
    // SAFETY: a plain Win32 call on a window this process owns; its result is the previous visibility.
    unsafe {
        // Returns whether it was visible before, not an error.
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
    Ok(())
}

/// Hides a window `show_inactive` may have shown. That one goes around tao, whose `hide` then thinks the window is
/// already hidden and does nothing: the bar stayed on screen however often it was closed.
pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
    window.hide()?;
    let hwnd = HWND(window.hwnd()?.0);
    // SAFETY: a plain Win32 call on a window this process owns; its result is the previous visibility.
    unsafe {
        let _ = ShowWindow(hwnd, SW_HIDE);
    }
    Ok(())
}

/// Cuts the window to `outline`, in physical pixels: outside it nothing shows, and the mouse reaches what is under it.
pub fn cut(window: &WebviewWindow, outline: &[(i32, i32)]) -> tauri::Result<()> {
    let hwnd = HWND(window.hwnd()?.0);
    let points: Vec<POINT> = outline.iter().map(|&(x, y)| POINT { x, y }).collect();
    // SAFETY: plain Win32 calls on a window this process owns. Windows owns the region once it took it; otherwise it is
    // deleted here.
    unsafe {
        let region = CreatePolygonRgn(&points, WINDING);
        if SetWindowRgn(hwnd, Some(region), true) == 0 {
            // It fails only for an invalid one: there is nothing to recover.
            let _ = DeleteObject(region.into());
            return Err(std::io::Error::last_os_error().into());
        }
    }
    Ok(())
}
