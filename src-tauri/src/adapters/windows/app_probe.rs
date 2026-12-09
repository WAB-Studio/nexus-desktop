//! `AppProbe` for Windows: processes (Toolhelp), visible top-level windows (as the reference
//! app lists them: unowned, not tool windows, not cloaked, with a title) and the processes
//! with an active session on any microphone (WASAPI session manager).

use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GW_OWNER, GWL_EXSTYLE, GetWindow, GetWindowLongPtrW, GetWindowTextW,
    GetWindowThreadProcessId, IsWindowVisible, WS_EX_TOOLWINDOW,
};
use windows::core::BOOL;

use crate::ports::PortError;
use crate::ports::app_probe::{AppProbe, AppSnapshot, ProcessInfo, WindowInfo};

pub struct WindowsAppProbe;

impl AppProbe for WindowsAppProbe {
    fn snapshot(&self) -> Result<AppSnapshot, PortError> {
        Ok(AppSnapshot {
            processes: processes()?,
            windows: windows(),
            mic_users: mic_users().map_err(|e| PortError::Failed(e.to_string()))?,
        })
    }
}

fn processes() -> Result<Vec<ProcessInfo>, PortError> {
    let failed = |e: windows::core::Error| PortError::Failed(e.to_string());
    let mut found = Vec::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).map_err(failed)?;
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let length = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(0);
            found.push(ProcessInfo {
                pid: entry.th32ProcessID,
                parent: entry.th32ParentProcessID,
                name: String::from_utf16_lossy(&entry.szExeFile[..length]),
            });
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    Ok(found)
}

fn windows() -> Vec<WindowInfo> {
    let mut found: Vec<WindowInfo> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(visit), LPARAM(&mut found as *mut _ as isize));
    }
    found
}

unsafe extern "system" fn visit(window: HWND, found: LPARAM) -> BOOL {
    let found = unsafe { &mut *(found.0 as *mut Vec<WindowInfo>) };
    if let Some(info) = unsafe { window_info(window) } {
        found.push(info);
    }
    true.into()
}

unsafe fn window_info(window: HWND) -> Option<WindowInfo> {
    unsafe {
        let owned = GetWindow(window, GW_OWNER).is_ok_and(|owner| !owner.is_invalid());
        let tool = GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_TOOLWINDOW.0 as isize != 0;
        if !IsWindowVisible(window).as_bool() || owned || tool {
            return None;
        }
        let mut cloaked = 0u32;
        let asked = DwmGetWindowAttribute(
            window,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut _,
            size_of::<u32>() as u32,
        );
        if asked.is_ok() && cloaked != 0 {
            return None;
        }
        let mut text = [0u16; 512];
        let length = usize::try_from(GetWindowTextW(window, &mut text)).ok()?;
        if length == 0 {
            return None;
        }
        let mut pid = 0;
        GetWindowThreadProcessId(window, Some(&mut pid));
        Some(WindowInfo {
            pid,
            title: String::from_utf16_lossy(&text[..length]),
        })
    }
}

fn mic_users() -> Result<Vec<u32>, wasapi::WasapiError> {
    // COM stays initialized for the life of the detection thread.
    let _ = wasapi::initialize_mta();
    let mut pids = Vec::new();
    let microphones =
        wasapi::DeviceEnumerator::new()?.get_device_collection(wasapi::Direction::Capture)?;
    for microphone in &microphones {
        let sessions = microphone?
            .get_iaudiosessionmanager()?
            .get_audiosessionenumerator()?;
        for session in &sessions {
            // A session can expire while being read: skip it rather than fail the snapshot.
            let Ok(session) = session else { continue };
            if session
                .get_state()
                .is_ok_and(|s| s == wasapi::SessionState::Active)
                && let Ok(pid) = session.get_process_id()
                && pid != 0
            {
                pids.push(pid);
            }
        }
    }
    Ok(pids)
}
