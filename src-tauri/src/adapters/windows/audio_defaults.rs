//! Windows' default output and microphone, asked of the audio service again only after it says a device changed
//! (`IMMNotificationClient`), not on every meetings tick. If the notice can't be set up, every call asks.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, Once, PoisonError};

use windows::Win32::Foundation::PROPERTYKEY;
use windows::Win32::Media::Audio::{
    DEVICE_STATE, EDataFlow, ERole, IMMDeviceEnumerator, IMMNotificationClient,
    IMMNotificationClient_Impl, MMDeviceEnumerator,
};
use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance};
use windows::core::{PCWSTR, implement};

use crate::ports::audio::Device;

/// Starts `true`, so the first call asks.
static CHANGED: AtomicBool = AtomicBool::new(true);
static WATCHED: AtomicBool = AtomicBool::new(false);
static WATCH: Once = Once::new();
/// The last answers, output then microphone; `None` not asked since the last change.
static KNOWN: Mutex<[Option<Option<Device>>; 2]> = Mutex::new([None, None]);

#[implement(IMMNotificationClient)]
struct Watcher;

impl IMMNotificationClient_Impl for Watcher_Impl {
    fn OnDeviceStateChanged(&self, _: &PCWSTR, _: DEVICE_STATE) -> windows::core::Result<()> {
        changed()
    }

    fn OnDeviceAdded(&self, _: &PCWSTR) -> windows::core::Result<()> {
        changed()
    }

    fn OnDeviceRemoved(&self, _: &PCWSTR) -> windows::core::Result<()> {
        changed()
    }

    fn OnDefaultDeviceChanged(
        &self,
        _: EDataFlow,
        _: ERole,
        _: &PCWSTR,
    ) -> windows::core::Result<()> {
        changed()
    }

    // A volume or another property: the defaults stay the same.
    fn OnPropertyValueChanged(&self, _: &PCWSTR, _: &PROPERTYKEY) -> windows::core::Result<()> {
        Ok(())
    }
}

fn changed() -> windows::core::Result<()> {
    CHANGED.store(true, Ordering::Relaxed);
    Ok(())
}

/// The default `microphone` (else output): the one known since the last change, or `ask`'s answer. The calling
/// thread has joined COM.
pub fn known(microphone: bool, ask: impl FnOnce() -> Option<Device>) -> Option<Device> {
    WATCH.call_once(watch);
    if !WATCHED.load(Ordering::Relaxed) {
        return ask();
    }
    let slot = usize::from(microphone);
    {
        let mut known = KNOWN.lock().unwrap_or_else(PoisonError::into_inner);
        if CHANGED.swap(false, Ordering::Relaxed) {
            *known = [None, None];
        }
        if let Some(device) = &known[slot] {
            return device.clone();
        }
    }
    // Asked without the lock; a change meanwhile sets `CHANGED` again, and the next call asks.
    let device = ask();
    KNOWN.lock().unwrap_or_else(PoisonError::into_inner)[slot] = Some(device.clone());
    device
}

fn watch() {
    // SAFETY: plain COM calls on a thread that joined COM; the callback only sets a flag.
    let registered = unsafe {
        CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL).and_then(
            |enumerator| {
                let client: IMMNotificationClient = Watcher.into();
                enumerator.RegisterEndpointNotificationCallback(&client)?;
                Ok((enumerator, client))
            },
        )
    };
    match registered {
        Ok(kept) => {
            // Registered while Nexus runs: never released.
            std::mem::forget(kept);
            WATCHED.store(true, Ordering::Relaxed);
        }
        Err(e) => {
            log::warn!("audio device changes not followed, the defaults are asked each time: {e}")
        }
    }
}
