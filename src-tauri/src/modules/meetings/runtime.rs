//! Wires meetings into the app: the Windows adapters, the detection loop (only while the
//! module is on), processing in the background, the local MCP and the small always-on-top window
//! that asks before recording and shows the live captions.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use tauri::webview::PageLoadEvent;
use tauri::{
    App, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Runtime, WebviewUrl,
    WebviewWindowBuilder,
};
use uuid::Uuid;

use super::detect::{DiscordGate, detect};
use super::live::{Caption, Trouble};
use super::manifest;
use super::overview::{self, Current, Stage};
use super::processing::{self, Job, Ports};
use super::service::change::Change;
use super::service::manage::Wait;
use super::service::{Meetings, Prompt};
use super::sources::{Mic, Moved};
use super::state::MeetingState;
use super::{ID, approval, captions, import, mcp, note_wait, notice};
use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::deepgram::Deepgram;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::windows::app_probe::WindowsAppProbe;
use crate::adapters::windows::audio_capture::WasapiCapture;
use crate::adapters::windows::tool_window;
use crate::commands::meetings_recording;
use crate::commands::modules::Registry;
use crate::core::background::{BackgroundJobs, Job as BackgroundJob};
use crate::core::held_notifier::HeldNotifier;
use crate::core::notices::Notices;
use crate::core::notifications::{MEETING_PROMPT, MEETING_RECOVER};
use crate::core::outbox::Outbox;
use crate::core::settings::AfterMeeting;
use crate::i18n::text;
use crate::ports::PortError;
use crate::ports::app_probe::AppProbe;
use crate::ports::meeting_directory::MeetingDirectory;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{NoticeMemory, Notifier, SecretStore};
use crate::settings::SettingsState;
use crate::testing::TestMcp;
use crate::tray;

pub type MeetingsState = Mutex<Meetings>;
pub type CaptionsState = Mutex<Vec<Caption>>;
/// The Meetings view's level meters (`meter`).
pub type MeterState = Mutex<super::meter::Meter>;

/// Where every recording's folder is.
pub struct Root(pub PathBuf);

pub const PROMPT_WINDOW: &str = "meeting-prompt";
/// Event with the current prompts, for the prompt window.
pub const MEETINGS_CHANGED: &str = "meetings-changed";
/// Event with the live captions of the recordings (RF-30).
pub const CAPTIONS_CHANGED: &str = "meeting-captions-changed";
/// Event with the meetings followed now (`overview::now`), for the Meetings view and the prompt window.
pub const NOW_CHANGED: &str = "meetings-now-changed";
/// Event: meetings were removed behind the view's back (a test run's reset or end), so it reads them again.
pub const HISTORY_CHANGED: &str = "meetings-history-changed";
/// Event with one level of the view's meters (`meter::Level`).
pub const LEVEL_CHANGED: &str = "meeting-level";
/// How long the prompt window shows "Saved, processing" after a recording ends.
const SAVED_SHOWN_MS: u64 = 5_000;

const TICK: Duration = Duration::from_secs(3);
/// The redesign's 380 px card inside the page's 12 px margin.
const PROMPT_WIDTH: f64 = 404.0;
const PROMPT_HEIGHT: f64 = 200.0;
/// Several prompts stack up to this; beyond it the window scrolls.
const PROMPT_MAX_HEIGHT: f64 = 640.0;
const PROMPT_MARGIN: f64 = 16.0;
/// Processing waits this long after a failure to reach Deepgram or Claude, doubling up to `MAX_RETRY`.
const FIRST_RETRY: Duration = Duration::from_secs(30);
const MAX_RETRY: Duration = Duration::from_secs(30 * 60);

pub fn setup(app: &App) -> tauri::Result<()> {
    let root = app.path().app_data_dir()?.join(ID);
    let store: Arc<dyn MeetingStore> = app.state::<Arc<SqlCipherStore>>().inner().clone();
    // Before the meetings look for what to process: a moved meeting is already processed.
    import::folders(&root, store.as_ref());
    let mut meetings = Meetings::new(root.clone(), Arc::new(WasapiCapture), store.clone());
    let handle = app.handle().clone();
    meetings.set_live_captions(Box::new(move |id, meeting| {
        captions::start(&handle, id, meeting)
    }));
    let handle = app.handle().clone();
    meetings.set_levels(Arc::new(move |level: super::meter::Level| {
        let _ = handle.emit(LEVEL_CHANGED, level);
        true
    }));
    app.manage(Mutex::new(meetings));
    app.manage(CaptionsState::default());
    app.manage(super::copilot::run::CopilotState::default());
    app.manage(MeterState::default());
    app.manage(Root(root));
    app.manage(store);
    let directory: Arc<dyn MeetingDirectory> = app.state::<Arc<SqlCipherStore>>().inner().clone();
    app.manage(directory);
    let library: Arc<dyn MeetingLibrary> = app.state::<Arc<SqlCipherStore>>().inner().clone();
    app.manage(library);
    notice::setup(app);
    let handle = app.handle().clone();
    thread::spawn(move || watch(&handle, &WindowsAppProbe));
    tauri::async_runtime::spawn(note_wait::run(app.handle().clone()));
    Ok(())
}

/// Runs on its own thread for the app's life; nothing here may panic (`panic = "abort"`).
fn watch(app: &AppHandle, probe: &dyn AppProbe) {
    // Recordings cut short last time are asked about after one tick, once setup is over and the
    // event loop runs: the window is never created while the app is still starting.
    thread::sleep(TICK);
    log_refresh(app);
    // Cleared when serving fails (its port taken), so a later tick tries again.
    let serving = Arc::new(AtomicBool::new(false));
    let mut last = Vec::new();
    let mut discord = DiscordGate::default();
    loop {
        thread::sleep(TICK);
        let on = enabled(app);
        if on && !serving.swap(true, Ordering::SeqCst) {
            let store = app.state::<Arc<dyn MeetingStore>>().inner().clone();
            match mcp::key(app.state::<Arc<dyn SecretStore>>().inner().as_ref()) {
                Ok(key) => {
                    let serving = serving.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(e) = mcp::serve(store, key).await {
                            log::warn!("meetings MCP not served on port {}: {e}", mcp::PORT);
                            serving.store(false, Ordering::SeqCst);
                        }
                    });
                }
                Err(e) => log::warn!("meetings MCP not served, no key: {e}"),
            }
        }
        // Test mode: only the scenario's meetings, never the calls really running on this PC.
        let testing = app
            .try_state::<TestMcp>()
            .is_some_and(|test| test.testing());
        // Turning the module off ends what it was following.
        let snapshot = (on && !testing).then(|| probe.snapshot().ok()).flatten();
        let mut seen = snapshot.as_ref().map(detect).unwrap_or_default();
        discord.apply(&mut seen);
        if let Some(test) = app.try_state::<TestMcp>() {
            seen.extend(test.meetings());
        }
        let (changed, jobs, moves) = {
            let state = app.state::<MeetingsState>();
            let mut meetings = lock(&state);
            let before = meetings.prompts();
            meetings.observe(&seen);
            if let Some(snapshot) = &snapshot {
                let running: Vec<u32> = snapshot.processes.iter().map(|p| p.pid).collect();
                meetings.programs_running(&running);
            }
            let capture = meetings.capture();
            let moves =
                meetings.defaults_now(capture.default_device(false), capture.default_device(true));
            (meetings.prompts() != before, meetings.take_jobs(), moves)
        };
        for (id, moved) in moves {
            tauri::async_runtime::spawn(follow_default_mic(app.clone(), id, moved));
        }
        let now = current(app);
        let shown = app.get_webview_window(PROMPT_WINDOW).is_some();
        if changed || now != last || window_wanted(app, &now) != shown {
            log_refresh(app);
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

/// The default microphone a recording opened is no longer Windows' default: it records the new one, and says so.
async fn follow_default_mic(app: AppHandle, id: Uuid, moved: Moved) {
    let mic = Mic {
        id: None,
        name: moved.to.clone(),
    };
    match meetings_recording::change(&app, id, Change::Mic(Some(mic))).await {
        Ok(()) => {
            lock(&app.state::<MeetingsState>()).moved(id, moved);
            log_refresh(&app);
        }
        Err(e) => log::warn!("meeting {id}: not moved to the new default microphone: {e}"),
    }
}

/// RF-37: the notifier everyone uses (`Arc<dyn Notifier>`) is `inner` behind a `HeldNotifier`,
/// which holds while a meeting records, and the test MCP's recorder. The OS notification adapter registers through
/// here, after `testing::setup`. Background loops notify through `Notices`, once per condition (RF-36).
pub fn manage_notifier<R: Runtime>(app: &App<R>, inner: Arc<dyn Notifier>) {
    let held = Arc::new(HeldNotifier::new(inner));
    app.manage(held.clone());
    let notifier = crate::testing::recording(app, held);
    let memory: Arc<dyn NoticeMemory> = app.state::<Arc<SqlCipherStore>>().inner().clone();
    app.manage(Notices::new(notifier.clone(), memory));
    app.manage(notifier);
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

/// Processes a group until it is done; without Deepgram, Claude, internet or Nodex it waits and retries
/// (a background job, RF-39: "Retry now" in the Sync view wakes it). Any other way out marks it failed, for the
/// view's Retry or Delete.
async fn process(app: AppHandle, mut jobs: Vec<Job>) {
    if !approval::may_pay(&app, &jobs) {
        log_refresh(&app);
        return;
    }
    let (Some(transcriber), Some(extractor), Some(registry), Some(outbox), Some(background)) = (
        app.try_state::<Deepgram>(),
        app.try_state::<ClaudeInterpreter>(),
        app.try_state::<Registry>(),
        app.try_state::<Arc<Outbox>>(),
        app.try_state::<BackgroundJobs>(),
    ) else {
        log::error!("meeting processing skipped: Deepgram, Claude or the outbox is not set up");
        failed(&app, &jobs);
        return;
    };
    let settings = app
        .try_state::<SettingsState>()
        .map(|s| s.get().meetings)
        .unwrap_or_default();
    let ports = Ports {
        transcriber: transcriber.inner(),
        extractor: extractor.inner(),
        registry: registry.inner(),
        outbox: outbox.as_ref(),
        store: app.state::<Arc<dyn MeetingStore>>().inner().as_ref(),
        library: app.state::<Arc<dyn MeetingLibrary>>().inner().as_ref(),
        summarise: settings.after_meeting != AfterMeeting::TranscribeOnly,
        suggest_labels: settings.suggest_labels,
    };
    let mut delay = FIRST_RETRY;
    let mut last_wait = String::new();
    loop {
        // Held for the whole try. Paused during a test run, which points Deepgram and Nodex to the fakes: only the
        // run's own recordings go on, and those are never processed outside it (they are deleted when it ends).
        let gate = background.gate().await;
        // A meeting deleted while it waited leaves the group; the rest are worked on now.
        {
            let state = app.state::<MeetingsState>();
            let mut meetings = lock(&state);
            jobs.retain(|job| meetings.has(job.manifest.id));
            meetings.wait(&ids(&jobs), None);
        }
        if jobs.is_empty() {
            log_refresh(&app);
            return;
        }
        let (now, rest) = processing::admitted(jobs.clone(), *gate);
        // A test run's recording outside its run is never processed: failed, so the view offers Delete.
        if !*gate && !rest.is_empty() {
            failed(&app, &rest);
            jobs = now.clone();
        }
        // The person's meetings during a test run wait for it to end ("Waiting its turn"), never sent to the fakes.
        if *gate && !rest.is_empty() {
            waiting(&app, &rest, Wait::Paused);
        }
        if now.is_empty() {
            drop(gate);
            if jobs.is_empty() {
                return;
            }
            background.wait(BackgroundJob::Meetings, FIRST_RETRY).await;
            continue;
        }
        lock(&app.state::<MeetingsState>()).trying(&ids(&now), true);
        log_refresh(&app);
        let result = processing::process(&now, &ports).await;
        drop(gate);
        let trouble = result.as_ref().err().and_then(Trouble::of);
        {
            let state = app.state::<MeetingsState>();
            let mut meetings = lock(&state);
            meetings.trying(&ids(&now), false);
            meetings.troubled(&ids(&now), trouble);
        }
        match result {
            Ok(()) => {
                background.attempted_with(BackgroundJob::Meetings, None, None);
                {
                    let state = app.state::<MeetingsState>();
                    let mut meetings = lock(&state);
                    for job in &now {
                        let _ = meetings.processed(job.manifest.id);
                    }
                }
                jobs.retain(|job| !now.iter().any(|n| n.manifest.id == job.manifest.id));
                if jobs.is_empty() {
                    log_refresh(&app);
                    return;
                }
                log_refresh(&app);
            }
            // RF-39: background sync retries by itself; signed out, it goes on after the next sign-in.
            Err(e @ (PortError::Unavailable(_) | PortError::SignInRequired(_))) => {
                // Once per reason, not on every retry.
                let wait = e.to_string();
                if wait != last_wait {
                    log::info!("meeting processing waits: {wait}");
                    last_wait = wait;
                }
                // Only a recording that just ended may notify, once; the rest wait in the Meetings view (RF-30).
                if let Some(notices) = app.try_state::<Notices>() {
                    let ended: Vec<_> = now.iter().map(|job| job.manifest.ended_at_ms).collect();
                    notice::after_wait(&notices, !transcriber.key_missing(), &ended);
                }
                background.attempted_with(BackgroundJob::Meetings, Some(&e), Some(delay));
                waiting(&app, &now, Wait::Unreachable);
                background.wait(BackgroundJob::Meetings, delay).await;
                delay = (delay * 2).min(MAX_RETRY);
            }
            Err(e) => {
                log::warn!("meeting processing failed: {e}");
                background.attempted_with(BackgroundJob::Meetings, Some(&e), None);
                failed(&app, &now);
                return;
            }
        }
    }
}

fn ids(jobs: &[Job]) -> Vec<Uuid> {
    jobs.iter().map(|job| job.manifest.id).collect()
}

/// Stopped until the view's Retry: never left looking as if it were still being processed.
fn failed(app: &AppHandle, jobs: &[Job]) {
    lock(&app.state::<MeetingsState>()).failed(&ids(jobs));
    log_refresh(app);
}

/// The view says why the group waits, and offers Retry and Delete meanwhile.
fn waiting(app: &AppHandle, jobs: &[Job], why: Wait) {
    lock(&app.state::<MeetingsState>()).wait(&ids(jobs), Some(why));
    log_refresh(app);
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
pub(super) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(crate) fn log_refresh(app: &AppHandle) {
    if let Err(e) = refresh(app) {
        log::warn!("meeting prompt not updated: {e}");
    }
}

/// The meetings followed now, as the view and the tray show them.
pub fn current(app: &AppHandle) -> Vec<Current> {
    // The watch thread can run before `modules::connect` manages Deepgram: `state` would panic (abort in release).
    let has_key = app
        .try_state::<Deepgram>()
        .is_some_and(|d| !d.key_missing());
    overview::now(&lock(&app.state::<MeetingsState>()), has_key)
}

/// The tray's "Stop recording" (RF-28): stops every recording.
pub fn stop_recordings(app: &AppHandle) {
    {
        let state = app.state::<MeetingsState>();
        let mut meetings = lock(&state);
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
    !shown_prompts(app).is_empty()
        || !lock(&app.state::<CaptionsState>()).is_empty()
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
            Stage::Recording {
                started_at_ms,
                paused_ms,
                paused_at_ms,
                ..
            } => {
                let app_name = serde_json::to_value(m.app).expect("apps serialize as strings");
                let app_name = text(&format!(
                    "meetings.apps.{}",
                    app_name.as_str().unwrap_or_default()
                ));
                Some(format!(
                    "{app_name} — {}",
                    clock(
                        paused_at_ms
                            .unwrap_or(now_ms)
                            .saturating_sub(started_at_ms)
                            .saturating_sub(paused_ms)
                    )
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

/// The prompts the person lets Nexus show (RF-47): a detected call or a cut recording is asked about only while
/// its kind is on and nothing is muted; the Discord server's name follows the person's own "Record".
pub fn shown_prompts(app: &AppHandle) -> Vec<Prompt> {
    let mut prompts = lock(&app.state::<MeetingsState>()).prompts();
    prompts.retain(|prompt| match prompt {
        Prompt::Record { .. } => crate::notifications::allows(app, MEETING_PROMPT),
        Prompt::Recover { .. } => crate::notifications::allows(app, MEETING_RECOVER),
        Prompt::Server { .. } => true,
    });
    prompts
}

/// Sends the prompts, captions and current meetings to the windows; the prompt window is open
/// while it has something to show.
pub fn refresh(app: &AppHandle) -> tauri::Result<()> {
    hold_notifications(app);
    let now = current(app);
    let wanted = window_wanted(app, &now);
    let prompts = shown_prompts(app);
    // Only the Discord server's name is typed: otherwise the window never takes the focus (R3-12).
    let typing = prompts.iter().any(|p| matches!(p, Prompt::Server { .. }));
    // Windows are created and destroyed on the main thread: this runs on the watch thread too.
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let changed = match handle.get_webview_window(PROMPT_WINDOW) {
            Some(window) if !wanted => window.destroy(),
            Some(window) => window.set_focusable(typing),
            None if wanted => open_prompt(&handle, typing),
            None => Ok(()),
        };
        if let Err(e) = changed {
            log::warn!("meeting prompt window not updated: {e}");
        }
    })?;
    show_in_tray(app, &now);
    let captions = lock(&app.state::<CaptionsState>()).clone();
    app.emit(NOW_CHANGED, now)?;
    app.emit(MEETINGS_CHANGED, prompts)?;
    app.emit(CAPTIONS_CHANGED, captions)
}

/// Bottom right, like a notification, and without taking the focus from the call. Transparent without the system's
/// frame and shadow, so only the page's cards show, and hidden until its page has loaded, so it never shows as a
/// blank window. Not `focusable` unless something is typed
/// in it (`WS_EX_NOACTIVATE`): a click on an inactive window that may be activated only activated it, so "Record" and
/// "Stop" took two clicks (R3-12).
fn open_prompt(app: &AppHandle, focusable: bool) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(
        app,
        PROMPT_WINDOW,
        WebviewUrl::App("meeting-prompt.html".into()),
    )
    .title(text("meetings.name"))
    .inner_size(PROMPT_WIDTH, PROMPT_HEIGHT)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .focusable(focusable)
    .visible(false)
    .on_page_load(|window, payload| {
        if payload.event() == PageLoadEvent::Finished
            && let Err(e) = tool_window::show_inactive(&window)
        {
            log::warn!("meeting prompt not shown: {e}");
        }
    });
    if let Some(corner) = corner(app, PROMPT_HEIGHT)? {
        builder = builder.position(corner.x, corner.y);
    }
    builder.build()?;
    Ok(())
}

/// The prompt window as tall as its content (`height`, logical), up to `PROMPT_MAX_HEIGHT`, still in its corner.
pub fn fit_prompt(app: &AppHandle, height: f64) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(PROMPT_WINDOW) else {
        return Ok(());
    };
    let height = height.clamp(1.0, PROMPT_MAX_HEIGHT);
    window.set_size(LogicalSize::new(PROMPT_WIDTH, height))?;
    if let Some(corner) = corner(app, height)? {
        window.set_position(corner)?;
    }
    Ok(())
}

/// Where a prompt window `height` tall sits: bottom right of the primary display's work area.
fn corner(app: &AppHandle, height: f64) -> tauri::Result<Option<LogicalPosition<f64>>> {
    let Some(monitor) = app.primary_monitor()? else {
        return Ok(None);
    };
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let right = f64::from(area.position.x) / scale + f64::from(area.size.width) / scale;
    let bottom = f64::from(area.position.y) / scale + f64::from(area.size.height) / scale;
    Ok(Some(LogicalPosition::new(
        right - PROMPT_WIDTH - PROMPT_MARGIN,
        bottom - height - PROMPT_MARGIN,
    )))
}
