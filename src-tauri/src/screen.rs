//! "Hey Nexus, mira esto" (RF-57): the monitor under the cursor is grabbed when the bar is about to open (by the
//! shortcut or the wake word), so the bar is never in it, and held in memory only. Claude gets it only by calling
//! the `capture_screen` tool while it handles the request; otherwise it is dropped when the request ends or the bar
//! closes. With Settings' "Screenshot with Hey Nexus" off, nothing is grabbed and the tool isn't offered.

use std::sync::{Arc, Mutex, PoisonError};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::adapters::windows::desktop::{self, Frame};
use crate::bar;
use crate::ports::PortError;
use crate::settings::SettingsState;

/// Event to the bar when Claude took the capture, `{ data }` (base64 PNG), for its thumbnail.
const SHARED: &str = "screen-shared";
/// Claude's vision works at this long edge at most (the bar scales pasted images to it too, RF-49).
const LONG_EDGE: u32 = 1568;

/// The frame grabbed for the request going on, if any.
#[derive(Default)]
pub struct HeldScreen(Mutex<Option<Frame>>);

impl HeldScreen {
    pub fn hold(&self, frame: Frame) {
        *self.lock() = Some(frame);
    }

    /// The request ended or the bar closed: the frame is gone. Whether there was one.
    pub fn drop_frame(&self) -> bool {
        self.lock().take().is_some()
    }

    /// The `capture_screen` tool: the held frame as a base64 PNG, scaled to `LONG_EDGE`. It is handed over once.
    pub fn share(&self) -> Result<String, PortError> {
        let frame = self.lock().take().ok_or_else(|| {
            log::warn!("screen: Claude asked for it, but no frame is held");
            PortError::Failed("no screen was captured when the bar opened".into())
        })?;
        let (width, height) = (frame.width, frame.height);
        let png = STANDARD.encode(desktop::png(&scaled(frame))?);
        log::info!("screen: {width}x{height} frame handed to Claude");
        Ok(png)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Frame>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub fn enabled(app: &AppHandle) -> bool {
    app.state::<SettingsState>()
        .get()
        .wake_screenshot
        .unwrap_or(true)
}

/// Before the bar shows: what the screen has now, when the setting is on.
pub fn grab(app: &AppHandle) {
    let Some(held) = app.try_state::<Arc<HeldScreen>>() else {
        return;
    };
    if !enabled(app) {
        held.drop_frame();
        log::info!("screen: not grabbed, Settings' Screenshot is off");
        return;
    }
    match desktop::monitor_under_cursor() {
        Ok(frame) => {
            log::info!("screen: {}x{} frame held", frame.width, frame.height);
            held.hold(frame);
        }
        Err(e) => {
            held.drop_frame();
            log::warn!("screen not captured: {e}");
        }
    }
}

/// Drops the frame Claude didn't ask for; `why` says when, for the log.
pub fn release(app: &AppHandle, why: &str) {
    let dropped = app
        .try_state::<Arc<HeldScreen>>()
        .is_some_and(|held| held.drop_frame());
    if dropped {
        log::info!("screen: frame dropped ({why})");
    }
}

/// Claude took the capture: the bar shows it as a thumbnail.
pub fn shown(app: &AppHandle, png: &str) {
    #[derive(Clone, Serialize)]
    struct Shared<'a> {
        data: &'a str,
    }
    log::info!("screen: the bar shows the thumbnail");
    if let Err(e) = app.emit_to(bar::LABEL, SHARED, Shared { data: png }) {
        log::warn!("screen thumbnail not shown: {e}");
    }
}

/// Averages square blocks so the long edge is at most `LONG_EDGE`.
fn scaled(frame: Frame) -> Frame {
    let step = frame.width.max(frame.height).div_ceil(LONG_EDGE).max(1);
    if step == 1 {
        return frame;
    }
    let (width, height) = (frame.width / step, frame.height / step);
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);
    for y in 0..height {
        for x in 0..width {
            let mut sum = [0u32; 4];
            for dy in 0..step {
                let row = ((y * step + dy) * frame.width + x * step) as usize * 4;
                for px in frame.rgba[row..row + step as usize * 4].as_chunks::<4>().0 {
                    sum.iter_mut()
                        .zip(px)
                        .for_each(|(s, &v)| *s += u32::from(v));
                }
            }
            rgba.extend(sum.map(|s| (s / (step * step)) as u8));
        }
    }
    Frame {
        width,
        height,
        rgba,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(width: u32, height: u32) -> Frame {
        Frame {
            width,
            height,
            rgba: vec![200; (width * height * 4) as usize],
        }
    }

    #[test]
    fn the_frame_is_dropped_when_the_tool_is_not_called() {
        let held = HeldScreen::default();
        held.hold(frame(10, 10));
        held.drop_frame();
        assert!(held.share().is_err());
    }
}
