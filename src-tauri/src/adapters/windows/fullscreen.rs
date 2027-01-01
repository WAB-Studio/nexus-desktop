//! What the person must not be interrupted in. A fullscreen game on the main screen (RF-69): Windows' own answer to "may
//! notifications show?" says a Direct3D fullscreen app or another fullscreen app is running, and the window in front is on
//! the primary monitor. And, for what comes up uninvited (RF-34), anything else Windows or the window in front says.

use windows::UI::Notifications::{ToastNotificationManager, ToastNotificationMode};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
};
use windows::Win32::UI::Shell::{
    QUNS_ACCEPTS_NOTIFICATIONS, QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN,
    SHQueryUserNotificationState,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_STYLE, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
    MONITORINFOF_PRIMARY, WS_CAPTION,
};

pub fn on_primary_monitor() -> bool {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: plain Win32 calls; `info` outlives them.
    unsafe {
        let Ok(state) = SHQueryUserNotificationState() else {
            return false;
        };
        if state != QUNS_RUNNING_D3D_FULL_SCREEN && state != QUNS_BUSY {
            return false;
        }
        let monitor = MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTONEAREST);
        GetMonitorInfoW(monitor, &mut info).as_bool() && info.dwFlags & MONITORINFOF_PRIMARY != 0
    }
}

/// Whether Windows says to let the person be: a fullscreen program, a presentation, the screen locked, or "Do not disturb",
/// which only the second answer knows. What it can't say counts as a yes; before Windows 11 22H2 that is "Do not disturb".
pub fn do_not_disturb() -> bool {
    // SAFETY: a plain Win32 call with no arguments.
    let state = unsafe { SHQueryUserNotificationState() };
    !(state.is_ok_and(|state| state == QUNS_ACCEPTS_NOTIFICATIONS)
        && mode().is_ok_and(|mode| mode == ToastNotificationMode::Unrestricted))
}

/// Windows 11 from 22H2.
pub fn says_do_not_disturb() -> bool {
    mode().is_ok()
}

fn mode() -> windows::core::Result<ToastNotificationMode> {
    ToastNotificationManager::GetDefault()?.NotificationMode()
}

/// The screen the window in front is on.
pub struct FrontScreen {
    /// A point of it, in physical pixels.
    pub at: (i32, i32),
    /// That window covers all of it, with no frame: a borderless game or a video, also on a screen Windows doesn't count.
    pub covered: bool,
}

/// `None` while no window is in front.
pub fn front_screen() -> Option<FrontScreen> {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let mut at = RECT::default();
    // SAFETY: plain Win32 calls; `info` and `at` outlive them.
    unsafe {
        let window = GetForegroundWindow();
        if window.is_invalid() {
            return None;
        }
        let monitor = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);
        if !GetMonitorInfoW(monitor, &mut info).as_bool() {
            return None;
        }
        GetWindowRect(window, &mut at).ok()?;
        let screen = info.rcMonitor;
        let framed = GetWindowLongPtrW(window, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
        let covers = at.left <= screen.left
            && at.top <= screen.top
            && at.right >= screen.right
            && at.bottom >= screen.bottom;
        Some(FrontScreen {
            at: (
                (screen.left + screen.right) / 2,
                (screen.top + screen.bottom) / 2,
            ),
            covered: covers && !framed && !is_desktop(window),
        })
    }
}

/// The desktop itself, which covers its screen too.
fn is_desktop(window: HWND) -> bool {
    let mut class = [0u16; 32];
    // SAFETY: a plain Win32 call; the buffer outlives it and is read only within the length it returned.
    let length = unsafe { GetClassNameW(window, &mut class) }.max(0) as usize;
    matches!(
        String::from_utf16_lossy(&class[..length]).as_str(),
        "Progman" | "WorkerW"
    )
}
