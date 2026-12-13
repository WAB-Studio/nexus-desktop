//! RF-71: minimize, maximize, restore, close or move a window to the other monitor. The window is named by its app
//! or title words, or is the one that was in front before the bar opened (remembered when the bar shows).

use std::sync::atomic::{AtomicIsize, Ordering};

use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITOR_DEFAULTTONEAREST, MONITORINFO,
    MonitorFromWindow,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowRect, IsIconic, IsWindow, IsZoomed, PostMessageW, SW_MAXIMIZE, SW_MINIMIZE,
    SW_RESTORE, SWP_NOACTIVATE, SWP_NOZORDER, SetForegroundWindow, SetWindowPos, ShowWindow,
    WM_CLOSE,
};
use windows::core::BOOL;

use super::app_probe::top_windows;
use super::foreground::process_name;
use crate::modules::pc::names::key;
use crate::ports::PortError;
use crate::ports::pc::WindowAction;

/// The window in front when the bar was last opened; 0 for none.
static BEFORE_BAR: AtomicIsize = AtomicIsize::new(0);

/// Before the bar shows: the window the person was in.
pub fn remember_front() {
    BEFORE_BAR.store(super::desktop::foreground_window(), Ordering::Relaxed);
}

/// The window in front before the bar opened, while it still exists.
pub fn before_bar() -> Option<HWND> {
    let window = HWND(BEFORE_BAR.load(Ordering::Relaxed) as *mut _);
    // SAFETY: only checks whether the handle still names a window.
    (!window.is_invalid() && unsafe { IsWindow(Some(window)) }.as_bool()).then_some(window)
}

/// `target`'s front-most window (its title or its program's name holds the words), else the one before the bar.
pub fn find(target: Option<&str>) -> Result<(HWND, String), PortError> {
    let Some(target) = target.map(key).filter(|t| !t.is_empty()) else {
        let window =
            before_bar().ok_or_else(|| PortError::Failed("no window was in front".into()))?;
        return Ok((window, title_of(window)));
    };
    top_windows()
        .into_iter()
        .find(|(window, info)| {
            // SAFETY: a handle Windows just listed.
            let program = unsafe { process_name(*window) }.unwrap_or_default();
            key(&info.title).contains(&target) || key(program.trim_end_matches(".exe")) == target
        })
        .map(|(window, info)| (window, info.title))
        .ok_or_else(|| PortError::Failed("no open window has that name".into()))
}

fn title_of(window: HWND) -> String {
    top_windows()
        .into_iter()
        .find(|(w, _)| *w == window)
        .map(|(_, info)| info.title)
        .unwrap_or_default()
}

pub fn act(window: HWND, action: WindowAction) -> Result<(), PortError> {
    // SAFETY: plain Win32 calls on a window handle; a stale one only makes them fail.
    unsafe {
        match action {
            WindowAction::Minimize => {
                let _ = ShowWindow(window, SW_MINIMIZE);
            }
            WindowAction::Maximize => {
                let _ = ShowWindow(window, SW_MAXIMIZE);
            }
            WindowAction::Restore => {
                let _ = ShowWindow(window, SW_RESTORE);
                let _ = SetForegroundWindow(window);
            }
            // The program's own close, so it can ask to save.
            WindowAction::Close => PostMessageW(Some(window), WM_CLOSE, WPARAM(0), LPARAM(0))
                .map_err(|e| PortError::Failed(e.to_string()))?,
            WindowAction::OtherMonitor => to_other_monitor(window)?,
        }
    }
    Ok(())
}

/// Keeps the window's place and size relative to the work area, on the next monitor; a maximized one stays so.
unsafe fn to_other_monitor(window: HWND) -> Result<(), PortError> {
    let failed = |e: windows::core::Error| PortError::Failed(e.to_string());
    unsafe {
        let monitors = monitors();
        if monitors.len() < 2 {
            return Err(PortError::Failed("there is only one monitor".into()));
        }
        let here = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);
        let index = monitors.iter().position(|m| *m == here).unwrap_or(0);
        let (from, to) = (
            work_area(here),
            work_area(monitors[(index + 1) % monitors.len()]),
        );
        let maximized = IsZoomed(window).as_bool();
        if maximized || IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        let mut rect = RECT::default();
        GetWindowRect(window, &mut rect).map_err(failed)?;
        let width = (rect.right - rect.left).min(to.right - to.left);
        let height = (rect.bottom - rect.top).min(to.bottom - to.top);
        let x = (to.left + rect.left - from.left).clamp(to.left, to.right - width);
        let y = (to.top + rect.top - from.top).clamp(to.top, to.bottom - height);
        SetWindowPos(
            window,
            None,
            x,
            y,
            width,
            height,
            SWP_NOZORDER | SWP_NOACTIVATE,
        )
        .map_err(failed)?;
        if maximized {
            let _ = ShowWindow(window, SW_MAXIMIZE);
        }
    }
    Ok(())
}

fn monitors() -> Vec<HMONITOR> {
    unsafe extern "system" fn visit(
        monitor: HMONITOR,
        _: HDC,
        _: *mut RECT,
        found: LPARAM,
    ) -> BOOL {
        // SAFETY: `found` is the vector `monitors` passed, alive for the whole enumeration.
        unsafe { &mut *(found.0 as *mut Vec<HMONITOR>) }.push(monitor);
        true.into()
    }
    let mut found: Vec<HMONITOR> = Vec::new();
    // SAFETY: the callback only pushes into `found`, which outlives the call.
    let _ = unsafe {
        EnumDisplayMonitors(
            None,
            None,
            Some(visit),
            LPARAM(&mut found as *mut _ as isize),
        )
    };
    found
}

fn work_area(monitor: HMONITOR) -> RECT {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: `info` has its size set; a failure leaves it zeroed.
    let _ = unsafe { GetMonitorInfoW(monitor, &mut info) };
    info.rcWork
}
