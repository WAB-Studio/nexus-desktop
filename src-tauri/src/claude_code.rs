//! Keeps the PC's Claude Code up to date (RF-40), which only updates itself while it is open in a terminal: once
//! Nexus has looked for its own update and every day, never while a meeting records or studyAid's agents work.
//! A dev build does it only when asked.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager};

use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::claude::code::{self, Code, Model};
use crate::modules::studyaid::worker;
use crate::settings::{self, SettingsState};
use crate::testing::TestMcp;
use crate::updater::{self, UpdateError, recording};

/// `ClaudeCode`, whenever it changes.
const CHANGED: &str = "claude-code-changed";
const EVERY: Duration = Duration::from_secs(24 * 60 * 60);
/// After one that failed: the PC may just have started, with no network yet.
const FAILED_RETRY: Duration = Duration::from_secs(60 * 60);
/// How often it looks whether an update is due and nothing is in its way.
const LOOK: Duration = Duration::from_secs(60);

/// What the model pickers and Settings › System › Updates show.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCode {
    /// `None` until it answers.
    version: Option<String>,
    models: Vec<Model>,
    updating: bool,
    /// The last update didn't work; the installed version goes on.
    failed: bool,
}

struct State(Mutex<ClaudeCode>);

pub fn setup(app: &App) {
    app.manage(State(Mutex::new(ClaudeCode {
        version: None,
        models: code::models(&[]),
        updating: false,
        failed: false,
    })));
    if cfg!(debug_assertions) {
        return;
    }
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        // Nexus's own goes first: its install restarts Nexus, which would cut this one.
        updater::looked(&app).await;
        let mut last: Option<(Instant, bool)> = None;
        loop {
            let on = settings::consented(&app) && automatic(&app);
            let ago = last.map(|(at, worked)| (at.elapsed(), worked));
            if due(on, busy(&app).is_some(), ago) {
                // It is logged and shown where it fails.
                let worked = update(&app).await.is_ok();
                last = Some((Instant::now(), worked));
            }
            tokio::time::sleep(LOOK).await;
        }
    });
}

/// Whether Nexus updates it by itself; on unless switched off.
pub fn automatic(app: &AppHandle) -> bool {
    let settings = app.state::<SettingsState>().get();
    settings.claude_auto_update.unwrap_or(true)
}

/// `last`: how long ago it was last tried, in this run of Nexus, and whether it worked.
pub fn due(on: bool, busy: bool, last: Option<(Duration, bool)>) -> bool {
    let wait = |worked| if worked { EVERY } else { FAILED_RETRY };
    on && !busy && last.is_none_or(|(ago, worked)| ago >= wait(worked))
}

/// What an update waits for.
fn busy(app: &AppHandle) -> Option<UpdateError> {
    if recording(app) {
        Some(UpdateError::Recording)
    } else if !worker::under_way(app).is_empty() {
        Some(UpdateError::Studying)
    } else {
        None
    }
}

/// Nexus's own install waits for it: the restart would cut it.
pub(crate) fn updating(app: &AppHandle) -> bool {
    now(app).updating
}

pub fn now(app: &AppHandle) -> ClaudeCode {
    app.state::<State>().0.lock().unwrap().clone()
}

fn change(app: &AppHandle, change: impl FnOnce(&mut ClaudeCode)) {
    let state = app.state::<State>();
    let mut code = state.0.lock().unwrap();
    change(&mut code);
    // A window that is closed or not listening just misses it.
    let _ = app.emit(CHANGED, &*code);
}

fn keep(known: &mut ClaudeCode, read: Code) {
    known.version = Some(read.version).filter(|version| !version.is_empty());
    known.models = code::models(&read.models);
}

/// Reads it again; what was known stays if it doesn't answer.
pub async fn read(app: &AppHandle) {
    if now(app).updating {
        return;
    }
    match app.state::<ClaudeInterpreter>().read_code().await {
        Ok(read) => change(app, |known| keep(known, read)),
        Err(e) => log::warn!("Claude Code not read: {e}"),
    }
}

pub async fn update(app: &AppHandle) -> Result<(), UpdateError> {
    // RNF-07: a test run changes nothing of the PC.
    if app.state::<TestMcp>().testing() {
        return Ok(());
    }
    if let Some(busy) = busy(app) {
        return Err(busy);
    }
    let mut already = false;
    change(app, |known| {
        already = std::mem::replace(&mut known.updating, true);
    });
    if already {
        return Err(UpdateError::Installing);
    }
    log::info!("Claude Code: updating");
    let updated = app.state::<ClaudeInterpreter>().update_code().await;
    match &updated {
        Ok(read) => log::info!("Claude Code: up to date, {}", read.version),
        Err(e) => log::warn!("Claude Code not updated: {e}"),
    }
    let failed = updated.as_ref().err().map(ToString::to_string);
    change(app, |known| {
        known.updating = false;
        known.failed = failed.is_some();
        if let Ok(read) = updated {
            keep(known, read);
        }
    });
    failed.map_or(Ok(()), |e| Err(UpdateError::Failed(e)))
}
