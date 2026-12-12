//! A fullscreen game on the main screen (RF-69): Windows' own answer to "may notifications show?" says a
//! Direct3D fullscreen app or another fullscreen app is running, and the window in front is on the primary monitor.

use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
};
use windows::Win32::UI::Shell::{
    QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, SHQueryUserNotificationState,
};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, MONITORINFOF_PRIMARY};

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
