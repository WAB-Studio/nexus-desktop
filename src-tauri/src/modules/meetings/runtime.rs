//! Wires meetings into the app: the Windows adapters, the detection loop (only while the
//! module is on), processing in the background, the local MCP and the small always-on-top window
//! that asks before recording and shows the live captions.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use tauri::{App, AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use uuid::Uuid;

use super::detect::{MeetingApp, detect};
use super::live::{self, Caption};
use super::manifest;
use super::overview::{self, Current, Stage};
use super::processing::{self, Job, Ports};
use super::recorder::Tap;
use super::service::{Meetings, Prompt};
use super::state::MeetingState;
use super::{ID, mcp};
use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::deepgram::{self, Deepgram};
use crate::adapters::windows::app_probe::WindowsAppProbe;
use crate::adapters::windows::audio_capture::WasapiCapture;
use crate::commands::modules::Registry;
use crate::core::held_notifier::HeldNotifier;
use crate::core::outbox::Outbox;
use crate::i18n::text;
use crate::ports::Notifier;
use crate::ports::PortError;
use crate::ports::app_probe::AppProbe;
use crate::testing::TestMcp;
use crate::tray;

pub type MeetingsState = Mutex<Meetings>;
pub type CaptionsState = Mutex<Vec<Caption>>;

/// Where every recording's folder is.
pub struct Root(pub PathBuf);

pub const PROMPT_WINDOW: &str = "meeting-prompt";
/// Event with the current prompts, for the prompt window.
pub const MEETINGS_CHANGED: &str = "meetings-changed";
/// Event with the live captions of the recordings (RF-30).
pub const CAPTIONS_CHANGED: &str = "meeting-captions-changed";
/// Event with the meetings followed now (`overview::now`), for the Meetings view and the prompt window.
pub const NOW_CHANGED: &str = "meetings-now-changed";
/// How long the prompt window shows "Saved, processing" after a recording ends.
const SAVED_SHOWN_MS: u64 = 5_000;

const TICK: Duration = Duration::from_secs(3);
const PROMPT_WIDTH: f64 = 360.0;
const PROMPT_HEIGHT: f64 = 200.0;
const PROMPT_MARGIN: f64 = 16.0;
/// Processing waits this long after a failure to reach Deepgram or Claude, doubling up to `MAX_RETRY`.
const FIRST_RETRY: Duration = Duration::from_secs(30);
const MAX_RETRY: Duration = Duration::from_secs(30 * 60);

pub fn setup(app: &App) -> tauri::Result<()> {
    let root = app.path().app_data_dir()?.join(ID);
    let mut meetings = Meetings::new(root.clone(), Arc::new(WasapiCapture));
    let handle = app.handle().clone();
    meetings.set_live_captions(Box::new(move |id, meeting| {
        start_captions(&handle, id, meeting)
    }));
    app.manage(Mutex::new(meetings));
    app.manage(CaptionsState::default());
    app.manage(Root(root));
    let handle = app.handle().clone();
    thread::spawn(move || watch(&handle, &WindowsAppProbe));
    Ok(())
}

fn watch(app: &AppHandle, probe: &dyn AppProbe) {
    // Recordings cut short last time are asked about right away.
    let _ = refresh(app);
    let mut serving = false;
    let mut last = Vec::new();
    loop {
        thread::sleep(TICK);
        let on = enabled(app);
        if on && !serving {
            serving = true;
            let root = app.state::<Root>().0.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = mcp::serve(root).await {
                    log::warn!("meetings MCP not served on port {}: {e}", mcp::PORT);
                }
            });
        }
        let mut seen = if on {
            probe.snapshot().map(|s| detect(&s)).unwrap_or_default()
        } else {
            Vec::new() // turning the module off ends what it was following
        };
        seen.extend(app.state::<TestMcp>().meetings());
        let (changed, jobs) = {
            let state = app.state::<MeetingsState>();
            let mut meetings = state.lock().unwrap();
            let before = meetings.prompts();
            meetings.observe(&seen);
            (meetings.prompts() != before, meetings.take_jobs())
        };
        let now = current(app);
        let shown = app.get_webview_window(PROMPT_WINDOW).is_some();
        if changed || now != last || window_wanted(app, &now) != shown {
            let _ = refresh(app);
        } else {
            hold_notifications(app);
        }
        show_in_tray(app, &now); // every tick: the tooltip's elapsed time
        last = now;
        for group in jobs {
            tauri::async_runtime::spawn(process(app.clone(), group));
        }
    }
}

/// RF-37: the notifier everyone uses (`Arc<dyn Notifier>`) is `inner` behind a `HeldNotifier`,
/// which holds while a meeting records, and the test MCP's recorder. The OS notification adapter registers through
/// here, after `testing::setup`.
pub fn manage_notifier<R: Runtime>(app: &App<R>, inner: Arc<dyn Notifier>) {
    let held = Arc::new(HeldNotifier::new(inner));
    app.manage(held.clone());
    app.manage(crate::testing::recording(app, held));
}

fn hold_notifications(app: &AppHandle) {
    let Some(held) = app.try_state::<Arc<HeldNotifier>>() else {
        return;
    };
    let recording = app
        .state::<MeetingsState>()
        .lock()
        .unwrap()
        .sessions()
        .iter()
        .any(|s| matches!(s.state, MeetingState::Recording(_)));
    if let Err(e) = held.set_recording(recording) {
        log::warn!("held notifications not delivered: {e}");
    }
}

/// Processes a group until it is done; without Deepgram, Claude or internet it waits and retries.
/// Another failure leaves it in processing until Nexus starts again.
async fn process(app: AppHandle, jobs: Vec<Job>) {
    let mut delay = FIRST_RETRY;
    loop {
        let outbox = app.state::<Arc<Outbox>>();
        let ports = Ports {
            transcriber: app.state::<Deepgram>().inner(),
            extractor: app.state::<ClaudeInterpreter>().inner(),
            registry: app.state::<Registry>().inner(),
            outbox: outbox.as_ref(),
            root: &app.state::<Root>().inner().0,
        };
        match processing::process(&jobs, &ports).await {
            Ok(()) => break,
            Err(PortError::Unavailable(e)) => {
                log::info!("meeting processing waits: {e}");
                tokio::time::sleep(delay).await;
                delay = (delay * 2).min(MAX_RETRY);
            }
            Err(e) => {
                log::warn!("meeting processing failed: {e}");
                return;
            }
        }
    }
    let state = app.state::<MeetingsState>();
    let mut meetings = state.lock().unwrap();
    for job in &jobs {
        let _ = meetings.processed(job.manifest.id);
    }
}

/// RF-30: live captions only with a Deepgram key; they end with the recording.
fn start_captions(app: &AppHandle, id: Uuid, meeting: MeetingApp) -> Option<Tap> {
    let deepgram = app.state::<Deepgram>();
    let (key, listen) = (deepgram.key().ok()?, deepgram.listen_url(true).ok()?);
    let (tap, audio) = live::tap();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        app.state::<CaptionsState>()
            .lock()
            .unwrap()
            .push(Caption::new(id, meeting));
        let _ = refresh(&app);
        let heard = |text: &str, is_final: bool| {
            let state = app.state::<CaptionsState>();
            let mut captions = state.lock().unwrap();
            if let Some(caption) = captions.iter_mut().find(|c| c.id == id) {
                caption.heard(text, is_final);
            }
            let _ = app.emit(CAPTIONS_CHANGED, captions.clone());
        };
        if let Err(e) = deepgram::live::stream(&listen, &key, audio, heard).await {
            log::warn!("live captions stopped: {e}");
        }
        app.state::<CaptionsState>()
            .lock()
            .unwrap()
            .retain(|c| c.id != id);
        let _ = refresh(&app);
    });
    Some(tap)
}

fn enabled(app: &AppHandle) -> bool {
    let registry = app.state::<Registry>();
    let modules = registry.read().unwrap().list();
    modules.iter().any(|m| m.id == ID && m.enabled)
}

/// The meetings followed now, as the view and the tray show them.
pub fn current(app: &AppHandle) -> Vec<Current> {
    let has_key = app.state::<Deepgram>().key().is_ok();
    overview::now(&app.state::<MeetingsState>().lock().unwrap(), has_key)
}

/// The tray's "Stop recording" (RF-28): stops every recording.
pub fn stop_recordings(app: &AppHandle) {
    {
        let state = app.state::<MeetingsState>();
        let mut meetings = state.lock().unwrap();
        for id in meetings.recording() {
            if let Err(e) = meetings.stop(id) {
                log::warn!("recording not stopped: {e}");
            }
        }
    }
    let _ = refresh(app);
}

/// The prompt window stays open while there is something to ask, a recording (to stop it) or
/// captions, and for a moment after a recording ends ("Saved, processing").
fn window_wanted(app: &AppHandle, now: &[Current]) -> bool {
    let saved_since = manifest::now_ms().saturating_sub(SAVED_SHOWN_MS);
    !app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .prompts()
        .is_empty()
        || !app.state::<CaptionsState>().lock().unwrap().is_empty()
        || now.iter().any(|m| match m.stage {
            Stage::Recording { .. } => true,
            Stage::Processing { ended_at_ms, .. } => ended_at_ms.is_some_and(|e| e >= saved_since),
            _ => false,
        })
}

/// "Recording: Zoom — 12:31" in the tray's tooltip, with "Stop recording" in its menu.
fn show_in_tray(app: &AppHandle, now: &[Current]) {
    let now_ms = manifest::now_ms();
    let recording: Vec<String> = now
        .iter()
        .filter_map(|m| match m.stage {
            Stage::Recording { started_at_ms } => {
                let app_name = serde_json::to_value(m.app).expect("apps serialize as strings");
                let app_name = text(&format!(
                    "meetings.apps.{}",
                    app_name.as_str().unwrap_or_default()
                ));
                Some(format!(
                    "{app_name} — {}",
                    clock(now_ms.saturating_sub(started_at_ms))
                ))
            }
            _ => None,
        })
        .collect();
    tray::set_recording(app, (!recording.is_empty()).then(|| recording.join(", ")));
}

/// `m:ss`, or `h:mm:ss` from an hour on.
fn clock(ms: u64) -> String {
    let s = ms / 1000;
    match s / 3600 {
        0 => format!("{}:{:02}", s / 60, s % 60),
        h => format!("{h}:{:02}:{:02}", s / 60 % 60, s % 60),
    }
}

/// Sends the prompts, captions and current meetings to the windows; the prompt window is open
/// while it has something to show.
pub fn refresh(app: &AppHandle) -> tauri::Result<()> {
    hold_notifications(app);
    let now = current(app);
    let wanted = window_wanted(app, &now);
    match app.get_webview_window(PROMPT_WINDOW) {
        Some(window) if !wanted => window.destroy()?,
        None if wanted => open_prompt(app)?,
        _ => {}
    }
    show_in_tray(app, &now);
    let prompts: Vec<Prompt> = app.state::<MeetingsState>().lock().unwrap().prompts();
    let captions = app.state::<CaptionsState>().lock().unwrap().clone();
    app.emit(NOW_CHANGED, now)?;
    app.emit(MEETINGS_CHANGED, prompts)?;
    app.emit(CAPTIONS_CHANGED, captions)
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
