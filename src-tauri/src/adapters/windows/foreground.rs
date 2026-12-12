use std::path::Path;
use std::time::Duration;

use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
};
use windows::core::PWSTR;

use crate::ports::PortError;
use crate::ports::activity::{ForegroundWatcher, ForegroundWindow};

/// Foreground window and idle time through Win32.
pub struct Win32Foreground;

impl ForegroundWatcher for Win32Foreground {
    fn foreground(&self) -> Result<Option<ForegroundWindow>, PortError> {
        // SAFETY: plain Win32 calls on a handle the system just returned; buffers outlive the calls.
        unsafe {
            let window = GetForegroundWindow();
            if window.is_invalid() {
                return Ok(None);
            }
            let mut title = [0u16; 512];
            let length = GetWindowTextW(window, &mut title).max(0) as usize;
            Ok(Some(ForegroundWindow {
                handle: window.0 as isize,
                app: process_name(window).unwrap_or_default(),
                title: String::from_utf16_lossy(&title[..length]),
            }))
        }
    }

    fn idle(&self) -> Result<Duration, PortError> {
        let mut input = LASTINPUTINFO {
            cbSize: size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        // SAFETY: `input` is a valid LASTINPUTINFO with its size set.
        let (read, now) = unsafe { (GetLastInputInfo(&mut input).as_bool(), GetTickCount()) };
        if !read {
            return Err(PortError::Failed("GetLastInputInfo".into()));
        }
        // Both are milliseconds since boot that wrap every 49.7 days.
        Ok(Duration::from_millis(now.wrapping_sub(input.dwTime).into()))
    }
}

/// `chrome.exe` for a Chrome window; None when the process can't be opened.
pub(crate) unsafe fn process_name(window: HWND) -> Option<String> {
    let mut pid = 0;
    // SAFETY: the caller passes a window handle; the process handle is closed before returning.
    unsafe {
        GetWindowThreadProcessId(window, Some(&mut pid));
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
        let path = String::from_utf16_lossy(&path[..size as usize]);
        Path::new(&path)
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
    }
}
