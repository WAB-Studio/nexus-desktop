//! The test MCP (RNF-07, RF-43): Claude Desktop drives the real app through it before each version. Off by default.
//! While on it listens only on 127.0.0.1, takes only the key made when it was turned on, points every app to the
//! fake servers, shows an indicator in the tray and the window, and turns itself off after 60 minutes.

mod bar_state;
mod fakes;
mod keys;
mod notices;
mod scenario;
mod server;
mod tools;

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;
use tauri::async_runtime::JoinHandle;
use tauri::{App, AppHandle, Emitter, Manager, Runtime};

use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::session::Session;
use crate::adapters::store::SqlCipherStore;
use crate::core::held_notifier::HeldNotifier;
use crate::modules::meetings::detect::DetectedMeeting;
use crate::modules::meetings::runtime::MeetingsState;
use crate::modules::meetings::{self, forget};
use crate::ports::{Notifier, PortError, Store};
use crate::tray;
use bar_state::BarState;
use fakes::{Fakes, now_ms};
pub use notices::Notices;
use notices::RecordingNotifier;
pub use scenario::Scenario;

/// `TestMcpStatus`, whenever it turns on or off.
pub const TEST_MCP_CHANGED: &str = "test-mcp-changed";
const LIFETIME: Duration = Duration::from_secs(60 * 60);

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestMcpStatus {
    pub on: bool,
    /// Its MCP address, `http://127.0.0.1:<port>/mcp`.
    pub url: Option<String>,
    /// Unix ms when it turns itself off.
    pub expires_at_ms: Option<u64>,
}

/// Shown once: the key is never stored nor shown again.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestMcpStarted {
    pub url: String,
    pub key: String,
    pub expires_at_ms: u64,
}

#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum TestMcpError {
    /// Real commands or texts are waiting: in test mode they would go to the fakes and be lost.
    #[error("the queue or the outbox has pending work")]
    PendingWork,
    #[error(transparent)]
    #[serde(untagged)]
    Port(#[from] PortError),
}

struct Running {
    key: String,
    url: String,
    started_at_ms: u64,
    expires_at_ms: u64,
    fakes: Arc<Fakes>,
    scenario: Scenario,
    tasks: Vec<JoinHandle<()>>,
}

#[derive(Default)]
pub struct TestMcp {
    running: Mutex<Option<Running>>,
    /// Meetings the `two_meetings` scenario adds to what the OS reports.
    meetings: Mutex<Vec<DetectedMeeting>>,
    /// Center of each element of the last `ui_tree`, by its ref.
    targets: Mutex<Vec<(i32, i32)>>,
    pub notices: Arc<Notices>,
    bar: BarState,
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
        running.as_ref().is_some_and(|r| same(&r.key, key))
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
        running.scenario = scenario;
        Ok(())
    }

    /// The bar reports what it shows; kept only during a test run.
    pub fn report_bar(&self, state: serde_json::Value) {
        if self.testing() {
            self.bar.set(state);
        }
    }

    /// Whether a meeting recorded at `started_at_ms` must wait: it is real, from before this test run, and the
    /// fakes stand in for Deepgram and Nodex now.
    pub fn holds(&self, started_at_ms: u64) -> bool {
        self.started_at_ms().is_some_and(|run| started_at_ms < run)
    }

    /// When this activation started, to tell what it saved.
    fn started_at_ms(&self) -> Option<u64> {
        let running = self.running.lock().unwrap();
        running.as_ref().map(|r| r.started_at_ms)
    }
}

/// After the store and before anything that reads it (the meetings' detection loop) or sends a command
/// (`modules::connect`). A test run the app quit in the middle of is forgotten here, before its commands could
/// reach the real servers.
pub fn setup<R: Runtime>(app: &App<R>) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(TestMcp::default());
    let marker = marker(app.handle())?;
    if let Ok(text) = fs::read_to_string(&marker) {
        if let Ok(since) = text.trim().parse::<u64>() {
            app.state::<Arc<SqlCipherStore>>()
                .forget_since(since as i64)?;
            // Before the meetings load their folders.
            forget::remove_since(&app.path().app_data_dir()?.join(meetings::ID), since);
        }
        fs::remove_file(&marker)?;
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
/// With `discard_pending`, pending work is dropped first instead of blocking the start.
pub async fn start<R: Runtime>(
    app: &AppHandle<R>,
    discard_pending: bool,
) -> Result<TestMcpStarted, TestMcpError> {
    stop(app).await?;
    if discard_pending && let Some(db) = app.try_state::<Arc<SqlCipherStore>>() {
        db.discard_pending()?;
    }
    let store = app.state::<Arc<dyn Store>>();
    if !store.pending_outbox().await?.is_empty() || !store.queue().await?.is_empty() {
        return Err(TestMcpError::PendingWork);
    }
    let key = new_key()?;
    let fakes = Arc::new(Fakes::default());
    let (fakes_url, fakes_task) = fakes::serve(fakes.clone()).await.map_err(failed)?;
    let (url, server_task) = match server::serve(app.clone()).await {
        Ok(served) => served,
        Err(e) => {
            fakes_task.abort();
            return Err(failed(e).into());
        }
    };
    let handle = app.clone();
    let timer = tauri::async_runtime::spawn(async move {
        tokio::time::sleep(LIFETIME).await;
        if let Err(e) = stop(&handle).await {
            log::warn!("test MCP timeout: {e}");
        }
    });
    let started_at_ms = now_ms();
    let expires_at_ms = started_at_ms + LIFETIME.as_millis() as u64;
    if let Err(e) = write_marker(app, started_at_ms) {
        [server_task, fakes_task, timer]
            .iter()
            .for_each(JoinHandle::abort);
        return Err(failed(e).into());
    }
    app.state::<Session>().mcp.use_fakes(Some(fakes_url));
    *app.state::<TestMcp>().running.lock().unwrap() = Some(Running {
        key: key.clone(),
        url: url.clone(),
        started_at_ms,
        expires_at_ms,
        fakes,
        scenario: Scenario::Fake,
        tasks: vec![server_task, fakes_task, timer],
    });
    app.state::<TestMcp>().notices.start();
    app.state::<TestMcp>()
        .set_scenario(app, Scenario::Fake)
        .expect("just turned on");
    changed(app);
    Ok(TestMcpStarted {
        url,
        key,
        expires_at_ms,
    })
}

/// Turns it off: the key stops working, what the test saved is forgotten and only then the apps point back to the
/// real servers, so a test command left pending never reaches Wilson's data. If forgetting fails they stay on the
/// (now stopped) fakes and the next start of the app forgets it.
pub async fn stop<R: Runtime>(app: &AppHandle<R>) -> Result<(), PortError> {
    let test = app.state::<TestMcp>();
    let Some(running) = test.running.lock().unwrap().take() else {
        return Ok(());
    };
    test.meetings.lock().unwrap().clear();
    test.notices.stop();
    test.bar.clear();
    app.state::<ClaudeInterpreter>().set_reachable(true);
    changed(app);
    let forgotten = forget_since(app, running.started_at_ms);
    if forgotten.is_ok() {
        if let Ok(marker) = marker(app) {
            let _ = fs::remove_file(marker);
        }
        app.state::<Session>().mcp.use_fakes(None);
    }
    // Last, with no await after it: the timer may be the task running this.
    running.tasks.iter().for_each(JoinHandle::abort);
    forgotten
}

/// Clears what the fakes received and the commands and texts saved since `since`.
fn reset<R: Runtime>(app: &AppHandle<R>, since: u64) -> Result<(), PortError> {
    let test = app.state::<TestMcp>();
    if let Some((fakes, _)) = test.fakes() {
        fakes.clear();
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
    app.state::<Arc<SqlCipherStore>>()
        .forget_since(since as i64)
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

fn new_key() -> Result<String, PortError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(failed)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Compares in constant time, so the key can't be guessed one character at a time.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0, |acc, (x, y)| acc | (x ^ y))
            == 0
}

fn off() -> PortError {
    PortError::Failed("the test MCP is off".into())
}

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}
