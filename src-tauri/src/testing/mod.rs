//! The test MCP (RNF-07, RF-43): Claude Desktop drives the real app through it before each version. Off by default.
//! While on it listens only on 127.0.0.1, takes only the key made when it was turned on, points every app to the
//! fake servers, shows an indicator in the tray and the window, and turns itself off after 6 hours. Background
//! sync is paused while it is on, so nothing pending is ever sent to the fakes.

mod audio;
mod bar_state;
mod catalog;
mod copilot;
pub mod fakes;
pub mod focus;
pub mod hearing;
mod keys;
mod notices;
pub mod pc;
mod saved;
mod scenario;
mod server;
mod studyaid;
pub mod tasks;
mod tools;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;
use tauri::async_runtime::JoinHandle;
use tauri::{App, AppHandle, Emitter, Manager, Runtime};

use crate::adapters::bearer::{new_key, same};
use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::claude::runner::Runner;
use crate::adapters::session::Session;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::wait;
use crate::core::background::{BackgroundJobs, JOBS};
use crate::core::held_notifier::HeldNotifier;
use crate::modules::meetings::detect::DetectedMeeting;
use crate::modules::meetings::runtime::MeetingsState;
use crate::modules::meetings::{self, forget, manifest};
use crate::modules::studyaid::work::Work;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{Notifier, PortError};
use crate::tray;
use bar_state::BarState;
pub use copilot::FAKE_ASSISTANT;
use fakes::{Fakes, now_ms};
pub use notices::Notices;
use notices::RecordingNotifier;
use saved::Saved;
pub use scenario::{Scenario, recorded};
pub use tasks::FakeClaude;

/// `TestMcpStatus`, whenever it turns on or off.
pub const TEST_MCP_CHANGED: &str = "test-mcp-changed";
/// To studyAid's module, before the apps point to other servers: nothing of one may reach the other. It looks for its
/// server again once they do.
pub const LEAVING: &str = "test-mcp-leaving";
const LIFETIME: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestMcpStatus {
    pub on: bool,
    /// Its MCP address, `http://127.0.0.1:<port>/mcp`.
    pub url: Option<String>,
    /// Unix ms when it turns itself off.
    pub expires_at_ms: Option<u64>,
}

/// Shown once: the key is never shown again, and kept only in the credential store so a restart doesn't end the run.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestMcpStarted {
    pub url: String,
    pub key: String,
    pub expires_at_ms: u64,
}

struct Running {
    key: String,
    url: String,
    port: u16,
    started_at_ms: u64,
    expires_at_ms: u64,
    fakes: Arc<Fakes>,
    scenario: Scenario,
    tasks: Vec<JoinHandle<()>>,
}

/// An element and its window: the left, top, width and height of each on the screen.
type Target = [[i32; 4]; 2];

#[derive(Default)]
pub struct TestMcp {
    running: Mutex<Option<Running>>,
    /// Meetings the `two_meetings` scenario adds to what the OS reports.
    meetings: Mutex<Vec<DetectedMeeting>>,
    /// Each element of the last `ui_tree`, by its ref.
    targets: Mutex<Vec<Target>>,
    pub notices: Arc<Notices>,
    bar: BarState,
    speaker: hearing::Speaker,
    /// One tool call at a time: two at once (UI Automation, input) left one hung and lost the session.
    calls: tokio::sync::Mutex<()>,
}

impl TestMcp {
    pub fn status(&self) -> TestMcpStatus {
        match &*self.running.lock().unwrap() {
            Some(r) => TestMcpStatus {
                on: true,
                url: Some(r.url.clone()),
                expires_at_ms: Some(r.expires_at_ms),
            },
            None => TestMcpStatus::default(),
        }
    }

    pub fn meetings(&self) -> Vec<DetectedMeeting> {
        self.meetings.lock().unwrap().clone()
    }

    /// The server checks every request against the key of the current activation, so a connection kept open
    /// from an earlier one gets nothing.
    fn accepts(&self, key: &str) -> bool {
        let running = self.running.lock().unwrap();
        // RNF-07: the 6 hours are wall-clock time; the turn-off timer may not count a PC's sleep.
        running
            .as_ref()
            .is_some_and(|r| r.expires_at_ms > now_ms() && same(&r.key, key))
    }

    /// Whether the fakes stand in for the apps now.
    pub fn testing(&self) -> bool {
        self.running.lock().unwrap().is_some()
    }

    fn fakes(&self) -> Option<(Arc<Fakes>, Scenario)> {
        let running = self.running.lock().unwrap();
        running.as_ref().map(|r| (r.fakes.clone(), r.scenario))
    }

    fn set_scenario<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        scenario: Scenario,
    ) -> Result<(), PortError> {
        let mut running = self.running.lock().unwrap();
        let running = running.as_mut().ok_or_else(off)?;
        *self.meetings.lock().unwrap() = scenario::apply(app, &running.fakes, scenario);
        // A scenario's calls are new calls: asked about again even if the last ones were declined.
        if let Some(meetings) = app.try_state::<MeetingsState>() {
            meetings
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .ask_again();
        }
        running.scenario = scenario;
        // A restart brings back this scenario too.
        saved::save(
            app,
            &Saved {
                key: running.key.clone(),
                port: running.port,
                expires_at_ms: running.expires_at_ms,
                scenario,
            },
        );
        Ok(())
    }

    /// When this activation started, to tell what it saved.
    fn started_at_ms(&self) -> Option<u64> {
        let running = self.running.lock().unwrap();
        running.as_ref().map(|r| r.started_at_ms)
    }

    /// The fake Google Drive while a test run is on (RF-66).
    pub fn drive(&self) -> Option<Arc<fakes::drive::FakeDrive>> {
        let running = self.running.lock().unwrap();
        running.as_ref().map(|r| r.fakes.1.clone())
    }

    /// The bar reports what it shows; kept only during a test run.
    pub fn report_bar(&self, state: serde_json::Value) {
        if self.testing() {
            self.bar.set(state);
        }
    }
}

/// After the store and before anything that reads it (the meetings' detection loop) or sends a command
/// (`modules::connect`). A test run the app quit in the middle of is forgotten here, before its commands could
/// reach the real servers.
pub fn setup<R: Runtime>(app: &App<R>) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(TestMcp::default());
    let recordings = app.path().app_data_dir()?.join(meetings::ID);
    let store = app.state::<Arc<SqlCipherStore>>();
    let marker = marker(app.handle())?;
    if let Ok(text) = fs::read_to_string(&marker) {
        if let Ok(since) = text.trim().parse::<u64>() {
            store.forget_since(since as i64)?;
            // Before the meetings load their folders.
            forget::remove_since(&recordings, store.inner().as_ref(), since);
        }
        fs::remove_file(&marker)?;
    }
    forget_test_meetings(&recordings, &store);
    // A run that comes back at the end of this start (`resume`) pauses sync from now, so no job tries in between
    // (R3-14: TimeLog uploaded while the Sync view said paused).
    if saved::load(app.handle()).is_some_and(|s| s.expires_at_ms > now_ms())
        && let Some(jobs) = app.try_state::<BackgroundJobs>()
    {
        *wait(jobs.pause_lock()) = true;
    }
    Ok(())
}

/// The notifier everyone uses: `held` behind a recorder for `read_state`, which keeps nothing outside a test run.
/// After `setup`.
pub fn recording<R: Runtime>(app: &App<R>, held: Arc<HeldNotifier>) -> Arc<dyn Notifier> {
    Arc::new(RecordingNotifier {
        inner: held,
        notices: app.state::<TestMcp>().notices.clone(),
    })
}

/// Holds the start of the current test run while it lasts.
fn marker<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<PathBuf> {
    Ok(app.path().app_data_dir()?.join("test-mcp-run"))
}

/// Turns it on with a new key and the `fake` scenario; on already, it starts over with a new key.
/// Only background sync can send what is pending (RF-39: nothing else waits to be sent), and it pauses first.
pub async fn start<R: Runtime>(app: &AppHandle<R>) -> Result<TestMcpStarted, PortError> {
    let saved = Saved {
        key: new_key()?,
        port: 0,
        expires_at_ms: now_ms() + LIFETIME.as_millis() as u64,
        scenario: Scenario::Fake,
    };
    activate(app, saved).await
}

/// At the end of the app's setup: an activation saved before a restart comes back with its key, port (a new one if
/// taken) and scenario, unless it expired.
pub fn resume<R: Runtime>(app: &AppHandle<R>) {
    let Some(saved) = saved::load(app) else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if saved.expires_at_ms <= now_ms() {
            saved::clear(&app);
        } else if let Err(e) = activate(&app, saved).await {
            log::warn!("test MCP not resumed: {e}");
            saved::clear(&app);
        } else {
            return;
        }
        // Not resumed: the sync `setup` paused goes on.
        if let Some(jobs) = app.try_state::<BackgroundJobs>() {
            *jobs.pause_lock().await = false;
            JOBS.into_iter().for_each(|job| jobs.retry_now(job));
        }
    });
}

async fn activate<R: Runtime>(
    app: &AppHandle<R>,
    saved: Saved,
) -> Result<TestMcpStarted, PortError> {
    stop(app).await?;
    let Saved {
        key,
        port,
        expires_at_ms,
        scenario,
    } = saved;
    let studyaid = fakes::studyaid::Fixtures::given();
    let fakes = Arc::new(Fakes::default().with_studyaid(studyaid));
    let (fakes_url, fakes_task) = fakes::serve(fakes.clone()).await.map_err(failed)?;
    let (port, server_task) = match server::serve(app.clone(), port).await {
        Ok(served) => served,
        Err(e) => {
            fakes_task.abort();
            return Err(failed(e));
        }
    };
    let handle = app.clone();
    let url = format!("http://127.0.0.1:{port}/mcp");
    let lifetime = Duration::from_millis(expires_at_ms.saturating_sub(now_ms()));
    let timer = tauri::async_runtime::spawn(async move {
        tokio::time::sleep(lifetime).await;
        if let Err(e) = stop(&handle).await {
            log::warn!("test MCP timeout: {e}");
        }
    });
    // Once the background tries running have ended, so none is halfway when the apps switch to the fakes.
    let jobs = app.try_state::<BackgroundJobs>();
    let mut sync = match &jobs {
        Some(jobs) => Some(jobs.inner().pause_lock().await),
        None => None,
    };
    // What earlier runs may have left goes before this one starts.
    if let Ok(data) = app.path().app_data_dir() {
        forget_test_meetings(
            &data.join(meetings::ID),
            &app.state::<Arc<SqlCipherStore>>(),
        );
    }
    let started_at_ms = now_ms();
    if let Err(e) = write_marker(app, started_at_ms) {
        [server_task, fakes_task, timer]
            .iter()
            .for_each(JoinHandle::abort);
        return Err(failed(e));
    }
    if let Some(paused) = sync.as_mut() {
        **paused = true;
    }
    app.state::<Arc<SqlCipherStore>>()
        .set_test_run(Some(started_at_ms as i64));
    leaving(app);
    app.state::<Arc<Runner>>()
        .pretend(Some(FakeClaude::Answers));
    app.state::<Session>().mcp.use_fakes(Some(fakes_url));
    if let Some(meetings) = app.try_state::<MeetingsState>() {
        meetings
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .set_test_capture(Some(Arc::new(audio::ToneCapture)));
    }
    drop(sync);
    *app.state::<TestMcp>().running.lock().unwrap() = Some(Running {
        key: key.clone(),
        url: url.clone(),
        port,
        started_at_ms,
        expires_at_ms,
        fakes,
        scenario,
        tasks: vec![server_task, fakes_task, timer],
    });
    app.state::<TestMcp>().notices.start();
    app.state::<TestMcp>()
        .set_scenario(app, scenario)
        .expect("just turned on");
    changed(app);
    Ok(TestMcpStarted {
        url,
        key,
        expires_at_ms,
    })
}

/// Turns it off: the key stops working, what the test saved is forgotten and only then the apps point back to the
/// real servers and background sync goes on, so a test command left pending never reaches Wilson's data. If
/// forgetting fails they stay on the (now stopped) fakes, sync stays paused, and the next start of the app forgets it.
pub async fn stop<R: Runtime>(app: &AppHandle<R>) -> Result<(), PortError> {
    let test = app.state::<TestMcp>();
    let Some(running) = test.running.lock().unwrap().take() else {
        return Ok(());
    };
    saved::clear(app);
    test.meetings.lock().unwrap().clear();
    test.notices.stop();
    test.bar.clear();
    test.speaker.say(Default::default());
    if let Some(meetings) = app.try_state::<MeetingsState>() {
        meetings
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .set_test_capture(None);
    }
    app.state::<ClaudeInterpreter>().set_reachable(true);
    changed(app);
    leaving(app);
    if let Some(work) = app.try_state::<Arc<Work>>() {
        work.test(false);
    }
    // The run's own meetings may still be processing against the fakes: their tries end first.
    let jobs = app.try_state::<BackgroundJobs>();
    let mut sync = match &jobs {
        Some(jobs) => Some(jobs.inner().pause_lock().await),
        None => None,
    };
    let forgotten = forget_since(app, running.started_at_ms);
    if forgotten.is_ok() {
        if let Ok(marker) = marker(app) {
            let _ = fs::remove_file(marker);
        }
        app.state::<Session>().mcp.use_fakes(None);
        app.state::<Arc<Runner>>().pretend(None);
        app.state::<Arc<SqlCipherStore>>().set_test_run(None);
        if let (Some(paused), Some(jobs)) = (sync.as_mut(), &jobs) {
            **paused = false;
            JOBS.into_iter().for_each(|job| jobs.retry_now(job));
        }
    }
    drop(sync);
    // Last, with no await after it: the timer may be the task running this.
    running.tasks.iter().for_each(JoinHandle::abort);
    forgotten
}

/// Clears what the fakes received and the commands and texts saved since `since`.
fn reset<R: Runtime>(app: &AppHandle<R>, since: u64) -> Result<(), PortError> {
    let test = app.state::<TestMcp>();
    if let Some((fakes, _)) = test.fakes() {
        fakes.clear();
        test.speaker.say(Default::default());
        test.notices.start();
    }
    forget_since(app, since)
}

/// The commands, texts and meeting recordings the run saved since `since`.
fn forget_since<R: Runtime>(app: &AppHandle<R>, since: u64) -> Result<(), PortError> {
    if let Some(state) = app.try_state::<MeetingsState>() {
        state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .forget_since(since);
    }
    if let Ok(data) = app.path().app_data_dir() {
        forget_test_meetings(
            &data.join(meetings::ID),
            &app.state::<Arc<SqlCipherStore>>(),
        );
    }
    let forgotten = app
        .state::<Arc<SqlCipherStore>>()
        .forget_since(since as i64);
    // An open meeting the run recorded is gone now: the view goes back to its list and says so (R3-13).
    let _ = app.emit(meetings::runtime::HISTORY_CHANGED, ());
    forgotten
}

/// Every test recording, its rows and its folder under `root`, also one whose files were busy when its run ended,
/// one from a run the app restarted in the middle of, or one an older version left behind: on each start too, until
/// it is gone.
fn forget_test_meetings(root: &Path, store: &SqlCipherStore) {
    for (dir, m) in manifest::all(root) {
        if !recorded(&m) {
            continue;
        }
        if let Err(e) = MeetingStore::delete(store, m.id) {
            log::warn!("test meeting {} not deleted from the store: {e}", m.id);
        }
        if let Err(e) = fs::remove_dir_all(&dir) {
            log::warn!("test meeting {} not deleted: {:?}", m.id, e.kind());
        }
    }
    if let Err(e) = store.forget_test_meetings(fakes::FAKE_OPENING) {
        log::warn!("test meetings not deleted from the store: {e}");
    }
}

fn write_marker<R: Runtime>(app: &AppHandle<R>, started_at_ms: u64) -> tauri::Result<()> {
    let marker = marker(app)?;
    fs::create_dir_all(marker.parent().expect("inside the data folder"))?;
    Ok(fs::write(marker, started_at_ms.to_string())?)
}

fn changed<R: Runtime>(app: &AppHandle<R>) {
    let status = app.state::<TestMcp>().status();
    tray::set_testing(app, status.on);
    let _ = app.emit(TEST_MCP_CHANGED, status);
}

fn leaving<R: Runtime>(app: &AppHandle<R>) {
    let _ = app.emit(LEAVING, ());
}

fn off() -> PortError {
    PortError::Failed("the test MCP is off".into())
}

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}
