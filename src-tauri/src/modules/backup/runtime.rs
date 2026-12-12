//! The backup in the app (RF-66): which Drive (the real one, or the fake during a test run), its settings, the state
//! the UI shows and the daily job, one more row in the Sync view (RF-39). Nothing runs before the privacy terms are
//! accepted (RF-64) or while a meeting records.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, Local};
use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager, Runtime};

use super::job::{self, Run, blocking};
use super::keys::{self, Secret};
use super::{BackupError, archive, restore};
use crate::adapters::google::drive::Drive;
use crate::adapters::store::{self, SqlCipherStore};
use crate::core::background::{BackgroundJobs, Job};
use crate::core::settings::BackupSettings;
use crate::ports::SecretStore;
use crate::ports::backup::BackupDrive;
use crate::settings::{self, SettingsState};
use crate::testing::TestMcp;

/// `BackupStatus`, whenever it changes.
pub const BACKUP_CHANGED: &str = "backup-changed";
/// Late enough not to slow the start (RNF-03).
const FIRST_CHECK: Duration = Duration::from_secs(2 * 60);
/// How often it looks whether today's copy is made.
const CHECK_EVERY: Duration = Duration::from_secs(60 * 60);
/// After a failed run.
const RETRY: Duration = Duration::from_secs(15 * 60);
/// While a meeting records.
const BUSY_RETRY: Duration = Duration::from_secs(10 * 60);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    pub connected: bool,
    pub account: Option<String>,
    pub active: bool,
    pub audio: bool,
    pub last: Option<String>,
    pub size: Option<u64>,
    pub running: bool,
    /// The last run's error code (`BackupError::code`).
    pub error: Option<String>,
}

/// A new phrase, shown once, and the 1-based positions of the words to type back.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activation {
    pub phrase: Vec<String>,
    pub check: Vec<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCopy {
    pub id: String,
    /// ISO instant.
    pub date: String,
    pub size: u64,
}

/// A phrase shown and not confirmed yet: in memory only, replaced by the next one.
struct Pending {
    secret: Secret,
    phrase: Vec<String>,
    check: Vec<u8>,
}

pub struct BackupState {
    drive: Arc<Drive>,
    pending: Mutex<Option<Pending>>,
    running: AtomicBool,
    error: Mutex<Option<&'static str>>,
    /// One run at a time.
    run: tokio::sync::Mutex<()>,
}

pub fn setup(app: &App) {
    let secrets = app.state::<Arc<dyn SecretStore>>().inner().clone();
    app.manage(BackupState {
        drive: Arc::new(Drive::new(secrets)),
        pending: Mutex::new(None),
        running: AtomicBool::new(false),
        error: Mutex::new(None),
        run: tokio::sync::Mutex::new(()),
    });
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move { watch(&app).await });
}

/// The fake Drive during a test run, else the person's.
pub fn drive<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn BackupDrive> {
    match app.state::<TestMcp>().drive() {
        Some(fake) => fake as Arc<dyn BackupDrive>,
        None => app.state::<BackupState>().drive.clone() as Arc<dyn BackupDrive>,
    }
}

/// The backup's settings: a test run keeps its own beside the fake Drive, so it never changes the person's key.
pub fn config<R: Runtime>(app: &AppHandle<R>) -> BackupSettings {
    match app.state::<TestMcp>().drive() {
        Some(fake) => fake.settings.lock().unwrap().clone(),
        None => app.state::<SettingsState>().get().backup,
    }
}

pub fn change(
    app: &AppHandle,
    change: impl FnOnce(&mut BackupSettings),
) -> Result<(), BackupError> {
    match app.state::<TestMcp>().drive() {
        Some(fake) => change(&mut fake.settings.lock().unwrap()),
        None => app
            .state::<SettingsState>()
            .update(|s| change(&mut s.backup))
            .map_err(|e| BackupError::Failed(e.to_string()))?,
    }
    Ok(())
}

pub fn status(app: &AppHandle) -> BackupStatus {
    let state = app.state::<BackupState>();
    let account = drive(app).account().unwrap_or_else(|e| {
        log::warn!("backup: drive account not read: {e}");
        None
    });
    let config = config(app);
    BackupStatus {
        connected: account.is_some(),
        account,
        active: config.public_key.is_some(),
        audio: config.audio,
        last: config.last,
        size: config.size,
        running: state.running.load(Ordering::SeqCst),
        error: state.error.lock().unwrap().map(str::to_string),
    }
}

pub fn changed(app: &AppHandle) {
    // An emit fails only while the app closes: nothing is left to tell.
    let _ = app.emit(BACKUP_CHANGED, status(app));
}

/// A new key; the active one stays until `confirm`.
pub fn activate(app: &AppHandle) -> Result<Activation, BackupError> {
    let secret = Secret::new()?;
    let phrase = secret.phrase(crate::i18n::language() == "es");
    let check = keys::positions()?;
    let activation = Activation {
        phrase: phrase.clone(),
        check: check.clone(),
    };
    *app.state::<BackupState>().pending.lock().unwrap() = Some(Pending {
        secret,
        phrase,
        check,
    });
    Ok(activation)
}

/// The words typed back match: the new public key is saved (the phrase and secret are dropped) and a first copy
/// is made in the background.
pub fn confirm(app: &AppHandle, words: &[String]) -> Result<(), BackupError> {
    let state = app.state::<BackupState>();
    let mut pending = state.pending.lock().unwrap();
    let matched = pending
        .as_ref()
        .is_some_and(|p| keys::matches(&p.phrase, &p.check, words));
    if !matched {
        return Err(BackupError::WrongWords);
    }
    let key = pending.take().expect("matched").secret.recipient();
    drop(pending);
    change(app, |b| b.public_key = Some(key))?;
    run_now(app);
    Ok(())
}

/// "Back up now": a run starts whatever the day. During a test run (sync paused) it runs against the fake at once.
pub fn run_now(app: &AppHandle) {
    if !ready(app) {
        return;
    }
    if app.state::<TestMcp>().testing() {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            // `run` logs its outcome and keeps it for Settings.
            let _ = run(&app).await;
        });
    } else {
        app.state::<BackgroundJobs>().retry_now(Job::Backup);
    }
}

/// Restores a copy: the phrase opens it (else `WrongPhrase`, nothing touched), it is staged and Nexus restarts to
/// put it in place. In a test run the copy is only opened and checked: the person's data is never replaced by one.
pub async fn restore(app: &AppHandle, id: &str, phrase: &str) -> Result<(), BackupError> {
    let secret = Secret::from_phrase(phrase)?;
    let encrypted = drive(app).download(id).await?;
    let copy = blocking(move || archive::unpack(&encrypted, &secret)).await?;
    if app.state::<TestMcp>().testing() {
        log::info!("backup: test run, the copy opened and was not applied");
        return Ok(());
    }
    let key = app
        .state::<Arc<dyn SecretStore>>()
        .get(store::KEY_NAME)?
        .ok_or_else(|| BackupError::Failed("no store key".into()))?;
    let (_, data) = dirs(app)?;
    blocking(move || restore::stage(&copy, &data, &key, store::migrations())).await?;
    log::info!("backup: copy staged, restarting to restore it");
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // After the command's answer reaches the window.
        tokio::time::sleep(Duration::from_secs(1)).await;
        app.restart();
    });
    Ok(())
}

/// Once at start, then every `CHECK_EVERY`: a run if today's copy isn't made. Woken early ("Back up now", "Retry
/// now"), it runs anyway.
async fn watch(app: &AppHandle) {
    let jobs = app.state::<BackgroundJobs>();
    let mut wait = FIRST_CHECK;
    log::info!("backup: daily check started");
    loop {
        let started = Instant::now();
        jobs.wait(Job::Backup, wait).await;
        let woken = started.elapsed() < wait;
        let gate = jobs.gate().await;
        wait = CHECK_EVERY;
        if *gate || !settings::consented(app) || !ready(app) {
            continue;
        }
        if crate::updater::recording(app) {
            wait = BUSY_RETRY;
            if woken {
                jobs.attempted_with(Job::Backup, None, Some(wait));
            }
            continue;
        }
        if !woken && !due(&config(app)) {
            continue;
        }
        let result = run(app).await;
        if result.is_err() {
            wait = RETRY;
        }
        let error = result.as_ref().err().map(BackupError::port);
        jobs.attempted_with(Job::Backup, error.as_ref(), Some(wait));
        drop(gate);
    }
}

/// Connected and turned on.
pub fn ready<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<BackupState>().is_some()
        && config(app).public_key.is_some()
        && drive(app).account().is_ok_and(|a| a.is_some())
}

/// No copy yet today (local date).
fn due(config: &BackupSettings) -> bool {
    let last = config
        .last
        .as_deref()
        .and_then(|last| DateTime::parse_from_rfc3339(last).ok());
    last.is_none_or(|last| last.with_timezone(&Local).date_naive() < Local::now().date_naive())
}

/// One run, its outcome kept in the settings and told to the UI.
async fn run(app: &AppHandle) -> Result<(), BackupError> {
    let state = app.state::<BackupState>();
    let _one = state.run.lock().await;
    state.running.store(true, Ordering::SeqCst);
    log::info!("backup: run started");
    let started = Instant::now();
    changed(app);
    let result = match prepare(app) {
        Ok(run) => job::run(&run).await,
        Err(e) => Err(e),
    };
    let result = result.and_then(|size| {
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        change(app, |b| {
            b.last = Some(now);
            b.size = Some(size);
        })
    });
    match &result {
        Ok(()) => log::info!("backup: copy made in {} ms", started.elapsed().as_millis()),
        Err(BackupError::Unavailable(e)) => log::info!("backup: {e}"),
        Err(e) => log::warn!("backup: {e}"),
    }
    *state.error.lock().unwrap() = result.as_ref().err().map(BackupError::code);
    state.running.store(false, Ordering::SeqCst);
    changed(app);
    result
}

fn prepare(app: &AppHandle) -> Result<Run, BackupError> {
    let config = config(app);
    let recipient = config
        .public_key
        .ok_or_else(|| BackupError::Failed("backup is off".into()))?;
    let (config_dir, data) = dirs(app)?;
    Ok(Run {
        drive: drive(app),
        store: app.state::<Arc<SqlCipherStore>>().inner().clone(),
        config: config_dir,
        data,
        app_version: app.package_info().version.to_string(),
        recipient,
        audio: config.audio,
        today: Local::now().date_naive(),
    })
}

/// The config folder (settings, rules) and the data folder (store, meetings).
pub fn dirs(app: &AppHandle) -> Result<(PathBuf, PathBuf), BackupError> {
    let path = app.path();
    let failed = |e: tauri::Error| BackupError::Failed(e.to_string());
    Ok((
        path.app_config_dir().map_err(failed)?,
        path.app_data_dir().map_err(failed)?,
    ))
}
