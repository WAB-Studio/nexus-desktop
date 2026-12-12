//! Focus mode on Windows (RF-59): processes through Toolhelp (one snapshot per look, the path only for a new
//! process) and the person's proxy settings through WinInet's per-connection options, which update the registry
//! and tell every browser at once. Neither needs an administrator.

use std::ffi::c_void;

use windows::Win32::Foundation::{CloseHandle, GlobalFree, HGLOBAL};
use windows::Win32::Networking::WinInet::{
    INTERNET_OPTION_PER_CONNECTION_OPTION, INTERNET_OPTION_REFRESH,
    INTERNET_OPTION_SETTINGS_CHANGED, INTERNET_PER_CONN, INTERNET_PER_CONN_AUTOCONFIG_URL,
    INTERNET_PER_CONN_FLAGS, INTERNET_PER_CONN_OPTION_LISTW, INTERNET_PER_CONN_OPTIONW,
    InternetQueryOptionW, InternetSetOptionW, PROXY_TYPE_AUTO_PROXY_URL, PROXY_TYPE_PROXY,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
    QueryFullProcessImageNameW, TerminateProcess,
};
use windows::core::PWSTR;

use super::app_probe;
use crate::ports::PortError;
use crate::ports::focus::{AutoProxy, Processes, ProxyState};

fn failed(e: windows::core::Error) -> PortError {
    PortError::Failed(e.to_string())
}

pub struct WindowsProcesses;

impl Processes for WindowsProcesses {
    fn pids(&self) -> Result<Vec<u32>, PortError> {
        Ok(app_probe::processes()?.into_iter().map(|p| p.pid).collect())
    }

    fn path(&self, pid: u32) -> Option<String> {
        // SAFETY: plain Win32 calls; the handle is closed before returning and the buffer is read only within the
        // length Windows wrote.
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
            Some(String::from_utf16_lossy(&path[..size as usize]))
        }
    }

    fn kill(&self, pid: u32) -> Result<(), PortError> {
        // SAFETY: plain Win32 calls on a handle closed before returning.
        unsafe {
            let process = OpenProcess(PROCESS_TERMINATE, false, pid).map_err(failed)?;
            let killed = TerminateProcess(process, 1);
            // Closing a handle fails only for an invalid one: there is nothing to recover.
            let _ = CloseHandle(process);
            killed.map_err(failed)
        }
    }
}

/// The LAN settings of the default connection (Internet Options › Connections), the ones the browsers follow.
pub struct WinInetProxy;

fn option(kind: INTERNET_PER_CONN) -> INTERNET_PER_CONN_OPTIONW {
    INTERNET_PER_CONN_OPTIONW {
        dwOption: kind,
        ..Default::default()
    }
}

fn list(options: &mut [INTERNET_PER_CONN_OPTIONW]) -> INTERNET_PER_CONN_OPTION_LISTW {
    INTERNET_PER_CONN_OPTION_LISTW {
        dwSize: size_of::<INTERNET_PER_CONN_OPTION_LISTW>() as u32,
        dwOptionCount: options.len() as u32,
        pOptions: options.as_mut_ptr(),
        ..Default::default()
    }
}

impl AutoProxy for WinInetProxy {
    fn read(&self) -> Result<ProxyState, PortError> {
        let mut options = [
            option(INTERNET_PER_CONN_FLAGS),
            option(INTERNET_PER_CONN_AUTOCONFIG_URL),
        ];
        let mut query = list(&mut options);
        let mut size = query.dwSize;
        // SAFETY: the list and its options outlive the call; the URL WinInet allocates is copied, then freed with
        // GlobalFree as its documentation asks.
        unsafe {
            InternetQueryOptionW(
                None,
                INTERNET_OPTION_PER_CONNECTION_OPTION,
                Some(&mut query as *mut _ as *mut c_void),
                &mut size,
            )
            .map_err(failed)?;
            let flags = options[0].Value.dwValue;
            let url = options[1].Value.pszValue;
            let pac = if url.is_null() {
                None
            } else {
                let text = url.to_string().ok();
                // The text is already copied out; freeing fails only for an invalid handle.
                let _ = GlobalFree(Some(HGLOBAL(url.0.cast())));
                text
            };
            let auto = flags & PROXY_TYPE_AUTO_PROXY_URL != 0;
            Ok(ProxyState {
                pac: pac.filter(|url| auto && !url.is_empty()),
                manual: flags & PROXY_TYPE_PROXY != 0,
            })
        }
    }

    fn set_pac(&self, url: Option<&str>) -> Result<(), PortError> {
        let mut flags = option(INTERNET_PER_CONN_FLAGS);
        let current = self.read_flags()?;
        flags.Value.dwValue = match url {
            Some(_) => current | PROXY_TYPE_AUTO_PROXY_URL,
            None => current & !PROXY_TYPE_AUTO_PROXY_URL,
        };
        let mut wide: Vec<u16> = url.unwrap_or_default().encode_utf16().chain([0]).collect();
        let mut address = option(INTERNET_PER_CONN_AUTOCONFIG_URL);
        address.Value.pszValue = PWSTR(wide.as_mut_ptr());
        let mut options = [flags, address];
        let set = list(&mut options);
        // SAFETY: the list, its options and the URL's buffer outlive the calls.
        unsafe {
            InternetSetOptionW(
                None,
                INTERNET_OPTION_PER_CONNECTION_OPTION,
                Some(&set as *const _ as *const c_void),
                set.dwSize,
            )
            .map_err(failed)?;
            // Programs already running read the new settings.
            let _ = InternetSetOptionW(None, INTERNET_OPTION_SETTINGS_CHANGED, None, 0);
            // Only a nudge: programs that miss it read the new proxy on their next connection.
            let _ = InternetSetOptionW(None, INTERNET_OPTION_REFRESH, None, 0);
        }
        Ok(())
    }
}

impl WinInetProxy {
    fn read_flags(&self) -> Result<u32, PortError> {
        let mut options = [option(INTERNET_PER_CONN_FLAGS)];
        let mut query = list(&mut options);
        let mut size = query.dwSize;
        // SAFETY: the list and its option outlive the call.
        unsafe {
            InternetQueryOptionW(
                None,
                INTERNET_OPTION_PER_CONNECTION_OPTION,
                Some(&mut query as *mut _ as *mut c_void),
                &mut size,
            )
            .map_err(failed)?;
            Ok(options[0].Value.dwValue)
        }
    }
}
