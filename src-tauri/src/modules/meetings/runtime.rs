//! Wires meetings into the app: the Windows adapters, the detection loop (only while the
//! module is on) and the small always-on-top window that asks before recording.

use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use tauri::{App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use super::ID;
use super::detect::detect;
use super::service::{Meetings, Prompt};
use crate::adapters::windows::app_probe::WindowsAppProbe;
use crate::adapters::windows::audio_capture::WasapiCapture;
use crate::commands::modules::Registry;
use crate::i18n::text;
use crate::ports::app_probe::AppProbe;
use crate::testing::TestMcp;

pub type MeetingsState = Mutex<Meetings>;

pub const PROMPT_WINDOW: &str = "meeting-prompt";
/// Event with the current prompts, for the prompt window.
pub const MEETINGS_CHANGED: &str = "meetings-changed";

const TICK: Duration = Duration::from_secs(3);
const PROMPT_WIDTH: f64 = 360.0;
const PROMPT_HEIGHT: f64 = 200.0;
const PROMPT_MARGIN: f64 = 16.0;

pub fn setup(app: &App) -> tauri::Result<()> {
    let root = app.path().app_data_dir()?.join(ID);
    app.manage(Mutex::new(Meetings::new(root, Arc::new(WasapiCapture))));
    let handle = app.handle().clone();
    thread::spawn(move || watch(&handle, &WindowsAppProbe));
    Ok(())
}

fn watch(app: &AppHandle, probe: &dyn AppProbe) {
    // Recordings cut short last time are asked about right away.
    let _ = refresh(app);
    loop {
        thread::sleep(TICK);
        let mut seen = if enabled(app) {
            probe.snapshot().map(|s| detect(&s)).unwrap_or_default()
        } else {
            Vec::new() // turning the module off ends what it was following
        };
        seen.extend(app.state::<TestMcp>().meetings());
        let changed = {
            let state = app.state::<MeetingsState>();
            let mut meetings = state.lock().unwrap();
            let before = meetings.prompts();
            meetings.observe(&seen);
            meetings.prompts() != before
        };
        if changed {
            let _ = refresh(app);
        }
    }
}

fn enabled(app: &AppHandle) -> bool {
    let registry = app.state::<Registry>();
    let modules = registry.read().unwrap().list();
    modules.iter().any(|m| m.id == ID && m.enabled)
}

/// Sends the prompts to the window, opening it while there is something to ask.
pub fn refresh(app: &AppHandle) -> tauri::Result<()> {
    let prompts: Vec<Prompt> = app.state::<MeetingsState>().lock().unwrap().prompts();
    match app.get_webview_window(PROMPT_WINDOW) {
        Some(window) if prompts.is_empty() => window.destroy()?,
        None if !prompts.is_empty() => open_prompt(app)?,
        _ => {}
    }
    app.emit(MEETINGS_CHANGED, prompts)
}

/// Bottom right, like a notification, and without taking the focus from the call.
fn open_prompt(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(
        app,
        PROMPT_WINDOW,
        WebviewUrl::App("meeting-prompt.html".into()),
    )
    .title(text("meetings.name"))
    .inner_size(PROMPT_WIDTH, PROMPT_HEIGHT)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false);
    if let Some(monitor) = app.primary_monitor()? {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let right = f64::from(area.position.x) / scale + f64::from(area.size.width) / scale;
        let bottom = f64::from(area.position.y) / scale + f64::from(area.size.height) / scale;
        builder = builder.position(
            right - PROMPT_WIDTH - PROMPT_MARGIN,
            bottom - PROMPT_HEIGHT - PROMPT_MARGIN,
        );
    }
    builder.build()?;
    Ok(())
}
