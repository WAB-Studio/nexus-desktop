//! Wires meetings into the app: the Windows adapters, the detection loop (only while the
//! module is on), processing in the background, the local MCP and the small always-on-top window
//! that asks before recording and shows the live captions.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use tauri::webview::PageLoadEvent;
use tauri::{App, AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use uuid::Uuid;

use super::detect::{MeetingApp, detect};
use super::live::{self, Caption};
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

pub type MeetingsState = Mutex<Meetings>;
pub type CaptionsState = Mutex<Vec<Caption>>;

/// Where every recording's folder is.
pub struct Root(pub PathBuf);

pub const PROMPT_WINDOW: &str = "meeting-prompt";
/// Event with the current prompts, for the prompt window.
pub const MEETINGS_CHANGED: &str = "meetings-changed";
/// Event with the live captions of the recordings (RF-30).
pub const CAPTIONS_CHANGED: &str = "meeting-captions-changed";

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

/// Runs on its own thread for the app's life; nothing here may panic (`panic = "abort"`).
fn watch(app: &AppHandle, probe: &dyn AppProbe) {
    // Recordings cut short last time are asked about after one tick, once setup is over and the
    // event loop runs: the window is never created while the app is still starting.
    thread::sleep(TICK);
    log_refresh(app);
    let mut serving = false;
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
        if let Some(test) = app.try_state::<TestMcp>() {
            seen.extend(test.meetings());
        }
        let (changed, jobs) = {
            let state = app.state::<MeetingsState>();
            let mut meetings = lock(&state);
            let before = meetings.prompts();
            meetings.observe(&seen);
            (meetings.prompts() != before, meetings.take_jobs())
        };
        if changed {
            log_refresh(app);
        } else {
            hold_notifications(app);
        }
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
    let recording = lock(&app.state::<MeetingsState>())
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
    let (Some(transcriber), Some(extractor), Some(registry), Some(outbox)) = (
        app.try_state::<Deepgram>(),
        app.try_state::<ClaudeInterpreter>(),
        app.try_state::<Registry>(),
        app.try_state::<Arc<Outbox>>(),
    ) else {
        log::error!("meeting processing skipped: Deepgram, Claude or the outbox is not set up");
        return;
    };
    let ports = Ports {
        transcriber: transcriber.inner(),
        extractor: extractor.inner(),
        registry: registry.inner(),
        outbox: outbox.as_ref(),
        root: &app.state::<Root>().inner().0,
    };
    let mut delay = FIRST_RETRY;
    loop {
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
    let mut meetings = lock(&state);
    for job in &jobs {
        let _ = meetings.processed(job.manifest.id);
    }
}

/// RF-30: live captions only with a Deepgram key; they end with the recording.
fn start_captions(app: &AppHandle, id: Uuid, meeting: MeetingApp) -> Option<Tap> {
    let deepgram = app.try_state::<Deepgram>()?;
    let (key, listen) = (deepgram.key().ok()?, deepgram.listen_url(true).ok()?);
    let (tap, audio) = live::tap();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        lock(&app.state::<CaptionsState>()).push(Caption::new(id, meeting));
        log_refresh(&app);
        let heard = |text: &str, is_final: bool| {
            let state = app.state::<CaptionsState>();
            let mut captions = lock(&state);
            if let Some(caption) = captions.iter_mut().find(|c| c.id == id) {
                caption.heard(text, is_final);
            }
            let _ = app.emit(CAPTIONS_CHANGED, captions.clone());
        };
        if let Err(e) = deepgram::live::stream(&listen, &key, audio, heard).await {
            log::warn!("live captions stopped: {e}");
        }
        lock(&app.state::<CaptionsState>()).retain(|c| c.id != id);
        log_refresh(&app);
    });
    Some(tap)
}

fn enabled(app: &AppHandle) -> bool {
    let Some(registry) = app.try_state::<Registry>() else {
        return false;
    };
    let modules = registry
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .list();
    modules.iter().any(|m| m.id == ID && m.enabled)
}

/// Quitting (`RunEvent::ExitRequested`) stops every recording and writes its end, so the next start
/// processes it instead of asking to recover it. Quick, and never panics.
pub fn end_on_exit(app: &AppHandle) {
    if let Some(state) = app.try_state::<MeetingsState>() {
        lock(&state).end_recordings();
    }
}

/// A panic elsewhere must not take the meetings down with it: the data under a poisoned lock is
/// still whole (every change to it is a single assignment or push).
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn log_refresh(app: &AppHandle) {
    if let Err(e) = refresh(app) {
        log::warn!("meeting prompt not updated: {e}");
    }
}

/// Sends the prompts and captions to the window, open while there is something to ask or show.
pub fn refresh(app: &AppHandle) -> tauri::Result<()> {
    hold_notifications(app);
    let prompts: Vec<Prompt> = lock(&app.state::<MeetingsState>()).prompts();
    let captions = lock(&app.state::<CaptionsState>()).clone();
    let empty = prompts.is_empty() && captions.is_empty();
    // Windows are created and destroyed on the main thread: this runs on the watch thread too.
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let changed = match handle.get_webview_window(PROMPT_WINDOW) {
            Some(window) if empty => window.destroy(),
            None if !empty => open_prompt(&handle),
            _ => Ok(()),
        };
        if let Err(e) = changed {
            log::warn!("meeting prompt window not updated: {e}");
        }
    })?;
    app.emit(MEETINGS_CHANGED, prompts)?;
    app.emit(CAPTIONS_CHANGED, captions)
}

/// Bottom right, like a notification, and without taking the focus from the call. Opaque, and
/// hidden until its page has loaded, so it never shows as a blank window.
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
    .focused(false)
    .visible(false)
    .on_page_load(|window, payload| {
        if payload.event() == PageLoadEvent::Finished
            && let Err(e) = window.show()
        {
            log::warn!("meeting prompt not shown: {e}");
        }
    });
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
