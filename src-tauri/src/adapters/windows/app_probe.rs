//! `AppProbe` for Windows: processes (Toolhelp), visible top-level windows (as the reference
//! app lists them: unowned, not tool windows, not cloaked, with a title) and the processes
//! with an active session on any microphone (WASAPI session manager).

use std::ffi::c_void;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GW_OWNER, GWL_EXSTYLE, GetWindow, GetWindowLongPtrW, GetWindowTextW,
    GetWindowThreadProcessId, IsWindowVisible, WS_EX_TOOLWINDOW,
};

use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::core::{BOOL, PCWSTR, PWSTR, w};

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

pub fn processes() -> Result<Vec<ProcessInfo>, PortError> {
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
        // Closing a handle fails only for an invalid one: there is nothing to recover.
        let _ = CloseHandle(snapshot);
    }
    Ok(found)
}

fn windows() -> Vec<WindowInfo> {
    top_windows().into_iter().map(|(_, info)| info).collect()
}

/// The visible top-level windows with their handles, front to back (`EnumWindows` follows the Z order).
pub(crate) fn top_windows() -> Vec<(HWND, WindowInfo)> {
    let mut found: Vec<(HWND, WindowInfo)> = Vec::new();
    unsafe {
        // `visit` stops the enumeration early by returning FALSE, which Windows reports as an error.
        let _ = EnumWindows(Some(visit), LPARAM(&mut found as *mut _ as isize));
    }
    found
}

unsafe extern "system" fn visit(window: HWND, found: LPARAM) -> BOOL {
    let found = unsafe { &mut *(found.0 as *mut Vec<(HWND, WindowInfo)>) };
    if let Some(info) = unsafe { window_info(window) } {
        found.push((window, info));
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
    active_sessions(wasapi::Direction::Capture)
}

/// The processes playing audio now: an active session on any output device.
pub fn players() -> Result<Vec<u32>, PortError> {
    active_sessions(wasapi::Direction::Render).map_err(|e| PortError::Failed(e.to_string()))
}

fn active_sessions(direction: wasapi::Direction) -> Result<Vec<u32>, wasapi::WasapiError> {
    // COM stays initialized for the life of the calling thread.
    let _ = wasapi::initialize_mta();
    let mut pids = Vec::new();
    let devices = wasapi::DeviceEnumerator::new()?.get_device_collection(direction)?;
    for device in &devices {
        let sessions = device?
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

/// The program's own name for itself, its file description (`Google Chrome`), if it has one.
pub fn description(pid: u32) -> Option<String> {
    // SAFETY: plain Win32 calls; the process handle is closed before using the path, and every buffer read
    // outlives the calls and is read only within the length Windows returned.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path = [0u16; 1024];
        let mut size = path.len() as u32;
        let read = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(path.as_mut_ptr()),
            &mut size,
        );
        // Closing a handle fails only for an invalid one: there is nothing to recover.
        let _ = CloseHandle(process);
        read.ok()?;
        let mut file = path[..size as usize].to_vec();
        file.push(0);
        let file = PCWSTR(file.as_ptr());
        let length = GetFileVersionInfoSizeW(file, None);
        if length == 0 {
            return None;
        }
        let mut data = vec![0u8; length as usize];
        GetFileVersionInfoW(file, None, length, data.as_mut_ptr().cast()).ok()?;
        let mut found: *mut c_void = std::ptr::null_mut();
        let mut bytes = 0u32;
        let translated = VerQueryValueW(
            data.as_ptr().cast(),
            w!("\\VarFileInfo\\Translation"),
            &mut found,
            &mut bytes,
        );
        if !translated.as_bool() || bytes < 4 {
            return None;
        }
        let (language, codepage) = (*found.cast::<u16>(), *found.cast::<u16>().add(1));
        let key: Vec<u16> =
            format!("\\StringFileInfo\\{language:04x}{codepage:04x}\\FileDescription\0")
                .encode_utf16()
                .collect();
        let mut chars = 0u32;
        if !VerQueryValueW(
            data.as_ptr().cast(),
            PCWSTR(key.as_ptr()),
            &mut found,
            &mut chars,
        )
        .as_bool()
            || chars == 0
        {
            return None;
        }
        let text = std::slice::from_raw_parts(found.cast::<u16>(), chars as usize);
        let text = String::from_utf16_lossy(text);
        let text = text.trim_end_matches('\0').trim();
        (!text.is_empty()).then(|| text.to_string())
    }
}
