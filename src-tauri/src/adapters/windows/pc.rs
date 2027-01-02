//! `Computer` on Windows (RF-71, RF-73): the launcher and the window control, plus media keys, the audio
//! endpoints' volume and mute, the clipboard, typing into the window the person was in, and power. Blocking calls,
//! some COM: run them off the UI thread.

use std::thread::sleep;
use std::time::Duration;

use uiautomation::UIAutomation;
use uiautomation::clipboards::Clipboard;
use wasapi::{DeviceEnumerator, Direction};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::System::Com::CLSCTX_ALL;
use windows::Win32::System::Power::{ES_SYSTEM_REQUIRED, SetSuspendState, SetThreadExecutionState};
use windows::Win32::System::Shutdown::LockWorkStation;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, SendInput,
    VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK, VK_VOLUME_DOWN,
    VK_VOLUME_MUTE, VK_VOLUME_UP,
};
use windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow;

use super::{desktop, launcher, window_control};
use crate::ports::PortError;
use crate::ports::pc::{Computer, MediaKey, Opened, WindowAction};

/// The window the person was in takes a moment to come back in front.
const REFOCUS: Duration = Duration::from_millis(250);

pub struct WindowsComputer;

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}

/// Windows counts the time to sleep anew, as if the PC had been used now: nothing to undo, and who suspends it by hand can.
pub fn stay_awake() {
    unsafe { SetThreadExecutionState(ES_SYSTEM_REQUIRED) };
}

impl Computer for WindowsComputer {
    fn open(&self, name: &str) -> Result<Opened, PortError> {
        launcher::open(name)
    }

    fn window(&self, action: WindowAction, target: Option<&str>) -> Result<String, PortError> {
        let (window, title) = window_control::find(target)?;
        window_control::act(window, action)?;
        Ok(title)
    }

    fn media(&self, key: MediaKey) -> Result<(), PortError> {
        press(match key {
            MediaKey::PlayPause => VK_MEDIA_PLAY_PAUSE,
            MediaKey::Next => VK_MEDIA_NEXT_TRACK,
            MediaKey::Previous => VK_MEDIA_PREV_TRACK,
            MediaKey::VolumeUp => VK_VOLUME_UP,
            MediaKey::VolumeDown => VK_VOLUME_DOWN,
            MediaKey::Mute => VK_VOLUME_MUTE,
        })
    }

    fn set_volume(&self, percent: u8) -> Result<(), PortError> {
        let volume = endpoint(Direction::Render)?;
        let level = f32::from(percent.min(100)) / 100.0;
        // SAFETY: a COM call on an interface activated on this thread.
        unsafe { volume.SetMasterVolumeLevelScalar(level, std::ptr::null()) }.map_err(failed)?;
        if percent > 0 {
            // SAFETY: as above.
            unsafe { volume.SetMute(false, std::ptr::null()) }.map_err(failed)?;
        }
        Ok(())
    }

    fn mute_microphone(&self, muted: bool) -> Result<(), PortError> {
        let volume = endpoint(Direction::Capture)?;
        // SAFETY: a COM call on an interface activated on this thread.
        unsafe { volume.SetMute(muted, std::ptr::null()) }.map_err(failed)
    }

    fn clipboard(&self) -> Result<String, PortError> {
        Clipboard::open().and_then(|c| c.get_text()).map_err(failed)
    }

    fn set_clipboard(&self, text: &str) -> Result<(), PortError> {
        Clipboard::open()
            .and_then(|c| c.set_text(text))
            .map_err(failed)
    }

    fn type_text(&self, text: &str) -> Result<(), PortError> {
        let window = window_control::before_bar()
            .ok_or_else(|| PortError::Failed("no window was in front before the bar".into()))?;
        // SAFETY: Nexus is in front (the person just pressed Enter in the bar), so Windows lets it hand the focus on.
        let _ = unsafe { SetForegroundWindow(window) };
        sleep(REFOCUS);
        let front = || desktop::foreground_window() == window.0 as isize;
        if !front() {
            return Err(PortError::Failed(
                "the window didn't come back in front".into(),
            ));
        }
        let focused = UIAutomation::new()
            .and_then(|a| a.get_focused_element())
            .map_err(failed)?;
        if focused.is_password().unwrap_or(false) {
            return Err(PortError::Refused {
                code: "pc.errors.password",
                detail: String::new(),
            });
        }
        desktop::type_text(text, front)
    }

    fn lock(&self) -> Result<(), PortError> {
        // SAFETY: no arguments.
        unsafe { LockWorkStation() }.map_err(failed)
    }

    fn sleep(&self) -> Result<(), PortError> {
        // SAFETY: no pointers; sleep (not hibernate), letting wake events wake the PC.
        match unsafe { SetSuspendState(false, false, false) } {
            true => Ok(()),
            false => Err(failed(windows::core::Error::from_thread())),
        }
    }
}

/// A media key, as the keyboard's own would send it.
fn press(key: VIRTUAL_KEY) -> Result<(), PortError> {
    let input = |flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: key,
                wScan: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [
        input(KEYEVENTF_EXTENDEDKEY),
        input(KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP),
    ];
    // SAFETY: plain Win32 call with a local array of the declared size.
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    if sent as usize != inputs.len() {
        return Err(failed("input blocked"));
    }
    Ok(())
}

/// The default speakers' or microphone's volume control, on this thread's COM apartment.
fn endpoint(direction: Direction) -> Result<IAudioEndpointVolume, PortError> {
    let _ = wasapi::initialize_mta();
    let device = DeviceEnumerator::new()
        .and_then(|devices| devices.get_default_device(direction))
        .map_err(failed)?;
    // SAFETY: activating a service of an endpoint created on this thread.
    unsafe {
        device
            .as_immdevice()
            .Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
    }
    .map_err(failed)
}
