//! Taskbar buttons that flash or change title (RF-68): a hidden window registered as a shell hook gets
//! `HSHELL_FLASH` and `HSHELL_REDRAW` with the window's handle, on a thread of its own with its message loop. Also the
//! little a listener needs about that window: its process, its title, whether it is minimized, and bringing it to
//! the front.

use std::sync::OnceLock;

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, GetWindowTextW, HSHELL_HIGHBIT,
    HSHELL_REDRAW, IsIconic, MSG, RegisterClassW, RegisterShellHookWindow, RegisterWindowMessageW,
    SW_RESTORE, SetForegroundWindow, ShowWindow, WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSW,
};
use windows::core::w;

use super::foreground;

/// Not in the `windows` crate: what the shell sends when a taskbar button flashes.
const HSHELL_FLASH: usize = (HSHELL_REDRAW | HSHELL_HIGHBIT) as usize;

/// What the shell said about a taskbar button.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ShellEvent {
    Flash,
    /// Its title changed.
    Redraw,
}

type OnFlash = Box<dyn Fn(ShellEvent, isize) + Send + Sync>;

static ON_FLASH: OnceLock<OnFlash> = OnceLock::new();
/// The "SHELLHOOK" message's number, registered before the window.
static SHELL_MESSAGE: OnceLock<u32> = OnceLock::new();

/// Calls `on_flash` with each flash or title change and the window's handle, on the hook's thread. Only the first
/// call starts it.
pub fn watch(on_flash: impl Fn(ShellEvent, isize) + Send + Sync + 'static) {
    if ON_FLASH.set(Box::new(on_flash)).is_err() {
        return;
    }
    if let Err(e) = std::thread::Builder::new()
        .name("shell-hook".into())
        .spawn(run)
    {
        log::warn!("taskbar flashes not watched: {e}");
    }
}

fn run() {
    // SAFETY: plain Win32 calls on a window this thread creates and pumps; `msg` outlives each call.
    unsafe {
        let instance = match GetModuleHandleW(None) {
            Ok(module) => module.into(),
            Err(e) => {
                log::warn!("taskbar flashes not watched: {e}");
                return;
            }
        };
        let class = w!("NexusShellHook");
        RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: instance,
            lpszClassName: class,
            ..Default::default()
        });
        // Set once per run; a second hook finds it set, which is the same value.
        let _ = SHELL_MESSAGE.set(RegisterWindowMessageW(w!("SHELLHOOK")));
        // A plain top-level window never shown: a message-only one (HWND_MESSAGE) may not get the shell's messages.
        let window = match CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class,
            None,
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            None,
            None,
            Some(instance),
            None,
        ) {
            Ok(window) => window,
            Err(e) => {
                log::warn!("taskbar flashes not watched: {e}");
                return;
            }
        };
        if !RegisterShellHookWindow(window).as_bool() {
            log::warn!("taskbar flashes not watched: the shell hook was refused");
            return;
        }
        let mut msg = MSG::default();
        // -1 is an error, 0 is WM_QUIT: both end the loop.
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            DispatchMessageW(&msg);
        }
    }
}

unsafe extern "system" fn window_proc(
    window: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if SHELL_MESSAGE.get() == Some(&msg) {
        let event = match wparam.0 {
            HSHELL_FLASH => Some(ShellEvent::Flash),
            redraw if redraw == HSHELL_REDRAW as usize => Some(ShellEvent::Redraw),
            _ => None,
        };
        if let Some(event) = event
            && let Some(on_flash) = ON_FLASH.get()
        {
            on_flash(event, lparam.0);
        }
        return LRESULT(0);
    }
    // SAFETY: the default handling of a message for this thread's window.
    unsafe { DefWindowProcW(window, msg, wparam, lparam) }
}

/// `slack.exe` for a Slack window; None when its process can't be opened.
pub fn process_name(window: isize) -> Option<String> {
    // SAFETY: the handle came from the shell; a window gone since only makes the lookup fail.
    unsafe { foreground::process_name(HWND(window as _)) }
}

/// The window's title; empty when it has none or is gone.
pub fn title(window: isize) -> String {
    let mut text = [0u16; 512];
    // SAFETY: the buffer outlives the call; a stale handle answers 0.
    let length = unsafe { GetWindowTextW(HWND(window as _), &mut text) }.max(0) as usize;
    String::from_utf16_lossy(&text[..length])
}

pub fn is_minimized(window: isize) -> bool {
    // SAFETY: plain Win32 call; a stale handle answers false.
    unsafe { IsIconic(HWND(window as _)).as_bool() }
}

/// Restores the window if minimized and puts it in front. Windows may refuse the focus to a process in the
/// background; it then flashes the window instead.
pub fn bring_to_front(window: isize) {
    let window = HWND(window as _);
    // SAFETY: plain Win32 calls; a stale handle makes them do nothing.
    unsafe {
        if IsIconic(window).as_bool() {
            // Returns whether it was visible before, not an error.
            let _ = ShowWindow(window, SW_RESTORE);
        }
        // Windows may refuse the focus to a background process; the window is restored either way.
        let _ = SetForegroundWindow(window);
    }
}
