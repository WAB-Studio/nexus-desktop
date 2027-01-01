//! Updates (RNF-14): signed releases from GitHub, checked shortly after startup and every few hours. A new
//! version installs by itself (download, verify, restart), except while a meeting records or studyAid's agents work:
//! then it waits. A dev build (`tauri:dev`, debug) never checks or installs: the release would replace it.

use std::io;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{App, AppHandle, Manager, Url};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::{Mutex, Notify};

use crate::claude_code;
use crate::modules::studyaid::flows::{self, FlowInfo};
use crate::modules::studyaid::saves;
use crate::tray;

/// Late enough not to slow the start (RNF-03).
const FIRST_CHECK: Duration = Duration::from_secs(30);
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// A check that takes longer fails, so Settings never stays on "Looking for updates…".
const CHECK_LIMIT: Duration = Duration::from_secs(30);
/// While a meeting records, studyAid's agents work, Claude Code updates or a command is being sent, the install
/// waits and tries again this often.
const BUSY_RETRY: Duration = Duration::from_secs(10 * 60);
/// How long studyAid's pending work, one item after another, may put an update off. What it cuts then is done again by
/// itself; what the student asked for ends in minutes, and is never cut.
const PUT_OFF: Duration = Duration::from_secs(6 * 60 * 60);
/// A downloaded update looks this often whether it can go on.
const LOOK: Duration = Duration::from_secs(5);
/// What the student wrote and studyAid's server doesn't have yet: kept on this PC anyway.
const FLUSH: Duration = Duration::from_secs(10);
/// After a failed install the update stays pending and is tried again this soon.
const FAILED_RETRY: Duration = Duration::from_secs(15 * 60);
/// A download that found the disk full waits this long, then `DISK_FULL_AGAIN` for every later one: the
/// installer is downloaded whole each time, so trying every 15 minutes would only fill the disk again.
const DISK_FULL_RETRY: Duration = Duration::from_secs(60 * 60);
const DISK_FULL_AGAIN: Duration = Duration::from_secs(6 * 60 * 60);
/// A stalled connection fails the check or the download instead of stopping every later check until a restart.
const STALL: Duration = Duration::from_secs(30);
/// Where a release's installer may come from: GitHub, over https. The plugin only warns on a plain-http download
/// and takes any host; the signature still protects the bytes, but nothing else should be fetched.
const HOSTS: [&str; 2] = ["github.com", "api.github.com"];

/// The update found by the last check, waiting for the click; kept after a failed install.
#[derive(Default)]
struct Pending {
    update: Mutex<Option<Update>>,
    /// The last install failed (Settings › System says so until one works).
    failed: AtomicBool,
    /// One install at a time: the tray, Settings and the loop could otherwise run two installers.
    installing: AtomicBool,
    /// A version whose download didn't verify against the signing key: it never will, so the loop doesn't
    /// download it again every 15 minutes; only another version (or a click in Settings) is tried.
    unsigned: Mutex<Option<String>>,
    /// Since when studyAid's agents put the update off.
    put_off: std::sync::Mutex<Option<Instant>>,
    /// Installs in a row that failed on a full disk (Settings › System says so while it isn't 0).
    disk_full: AtomicU32,
    /// The loop has looked, and Nexus isn't restarting for what it found.
    looked: Notify,
}

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum UpdateError {
    #[error("no update to install")]
    NoUpdate,
    /// A meeting is recording: the install would cut it short (RF-28).
    #[error("a meeting is recording")]
    Recording,
    /// studyAid's agents are working: the install would cut them (RF-34).
    #[error("studyAid's agents are working")]
    Studying,
    #[error("the update is already installing")]
    Installing,
    #[error("not enough disk space for the update")]
    DiskFull,
    #[error("update: {0}")]
    Failed(String),
    #[error("a dev build doesn't update")]
    DevBuild,
}

impl From<tauri_plugin_updater::Error> for UpdateError {
    fn from(e: tauri_plugin_updater::Error) -> Self {
        Self::Failed(e.to_string())
    }
}

pub fn setup(app: &App) {
    app.manage(Pending::default());
    if cfg!(debug_assertions) {
        log::info!("update: dev build, no checks");
        return;
    }
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        log::info!("update: check loop started");
        loop {
            let found = check(&app).await;
            let unsigned = app.state::<Pending>().unsigned.lock().await.clone();
            let wait = match found {
                Ok(Some(version)) if unsigned.as_ref() == Some(&version) => EVERY,
                Ok(Some(_))
                    if recording(&app)
                        || studying(&app)
                        || sending(&app)
                        || claude_code::updating(&app) =>
                {
                    BUSY_RETRY
                }
                Ok(Some(_)) => match install(&app).await {
                    Ok(()) => EVERY,
                    Err(UpdateError::DiskFull) => {
                        log::warn!("update: not enough disk space");
                        match app.state::<Pending>().disk_full.load(Ordering::Relaxed) {
                            0 | 1 => DISK_FULL_RETRY,
                            _ => DISK_FULL_AGAIN,
                        }
                    }
                    Err(e) => {
                        log::warn!("{e}");
                        FAILED_RETRY
                    }
                },
                Ok(None) => EVERY,
                Err(e) => {
                    log::warn!("{e}");
                    EVERY
                }
            };
            app.state::<Pending>().looked.notify_one();
            tokio::time::sleep(wait).await;
        }
    });
}

/// Nexus has looked for its own update once, and no install is about to restart it.
pub(crate) async fn looked(app: &AppHandle) {
    app.state::<Pending>().looked.notified().await;
}

/// An update never cuts a recording short (RF-28).
pub(crate) fn recording(app: &AppHandle) -> bool {
    use crate::modules::meetings::{overview::Stage, runtime};
    app.try_state::<runtime::MeetingsState>().is_some()
        && runtime::current(app)
            .iter()
            .any(|m| matches!(m.stage, Stage::Recording { .. }))
}

/// Whether an update must wait for studyAid's flows (RF-34). `put_off`: how long they have made it wait.
pub fn waits_for(flows: &[FlowInfo], put_off: Duration) -> bool {
    (flows.iter()).any(|flow| !flow.background || put_off < PUT_OFF)
}

fn studying(app: &AppHandle) -> bool {
    let flows = flows::under_way(app);
    let pending = app.state::<Pending>();
    let mut since = pending.put_off.lock().unwrap();
    !flows.is_empty() && waits_for(&flows, since.get_or_insert_with(Instant::now).elapsed())
}

/// RF-39: a restart while a confirmed command is being sent would leave it failed although the app may have
/// applied it, with its card and Retry gone (a restart can't be held for it, see `lib.rs`).
fn sending(app: &AppHandle) -> bool {
    app.try_state::<std::sync::Arc<crate::core::outbox::Outbox>>()
        .is_some_and(|outbox| outbox.sending())
}

/// The newer version, if there is one.
pub async fn check(app: &AppHandle) -> Result<Option<String>, UpdateError> {
    if cfg!(debug_assertions) {
        return Err(UpdateError::DevBuild);
    }
    let checker = app
        .updater_builder()
        .configure_client(|client| client.connect_timeout(STALL).read_timeout(STALL))
        .build()?;
    let update = tokio::time::timeout(CHECK_LIMIT, checker.check())
        .await
        .map_err(|_| UpdateError::Failed("the update check took over 30 s".into()))??;
    if let Some(update) = &update {
        trusted(&update.download_url)?;
    }
    let version = update.as_ref().map(|u| u.version.clone());
    match &version {
        Some(version) => log::info!("update: v{version} available"),
        None => log::info!("update: up to date"),
    }
    *app.state::<Pending>().update.lock().await = update;
    tray::refresh(app);
    Ok(version)
}

/// An installer address the manifest may point at (RNF-14): https on GitHub, nothing else.
pub fn trusted(url: &Url) -> Result<(), UpdateError> {
    match url.scheme() == "https" && url.host_str().is_some_and(|host| HOSTS.contains(&host)) {
        true => Ok(()),
        false => Err(UpdateError::Failed(format!(
            "the update points at {url}, not at GitHub over https"
        ))),
    }
}

/// Whether the last install of the pending update failed.
pub fn install_failed(app: &AppHandle) -> bool {
    app.state::<Pending>().failed.load(Ordering::Relaxed)
}

/// Whether the last install failed on a full disk.
pub fn disk_full(app: &AppHandle) -> bool {
    app.state::<Pending>().disk_full.load(Ordering::Relaxed) > 0
}

/// What an update waits for, for the tray to say it.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Waits {
    Meeting,
    Study,
}

/// The version to install, for the tray menu. `recording`: as the tray has it, which may be telling it now.
pub fn pending(app: &AppHandle, recording: bool) -> Option<(String, Option<Waits>)> {
    let version = {
        let pending = app.try_state::<Pending>()?;
        let update = pending.update.try_lock().ok()?;
        update.as_ref()?.version.clone()
    };
    let waits = match () {
        () if recording => Some(Waits::Meeting),
        () if studying(app) => Some(Waits::Study),
        () => None,
    };
    Some((version, waits))
}

/// On Windows the installer closes Nexus and opens the new version.
pub async fn install(app: &AppHandle) -> Result<(), UpdateError> {
    if cfg!(debug_assertions) {
        return Err(UpdateError::DevBuild);
    }
    if recording(app) {
        return Err(UpdateError::Recording);
    }
    if studying(app) {
        return Err(UpdateError::Studying);
    }
    let pending = app.state::<Pending>();
    let update = pending.update.lock().await.clone();
    let update = update.ok_or(UpdateError::NoUpdate)?;
    if pending.installing.swap(true, Ordering::SeqCst) {
        return Err(UpdateError::Installing);
    }
    log::info!("update: installing v{}", update.version);
    let installed = match update.download(|_, _| {}, || {}).await {
        Ok(installer) => {
            // The download took a while: what began meanwhile isn't cut either.
            while recording(app) || studying(app) {
                tokio::time::sleep(LOOK).await;
            }
            let _ = tokio::time::timeout(FLUSH, saves::flush(app, None)).await;
            update.install(installer)
        }
        Err(e) => Err(e),
    };
    pending.failed.store(installed.is_err(), Ordering::Relaxed);
    if let Err(
        tauri_plugin_updater::Error::Minisign(_)
        | tauri_plugin_updater::Error::SignatureUtf8(_)
        | tauri_plugin_updater::Error::SignedVersionMismatch { .. }
        | tauri_plugin_updater::Error::MissingSignedVersion,
    ) = &installed
    {
        *pending.unsigned.lock().await = Some(update.version.clone());
    }
    pending.installing.store(false, Ordering::SeqCst);
    match &installed {
        Err(tauri_plugin_updater::Error::Io(e)) if no_space(e) => {
            pending.disk_full.fetch_add(1, Ordering::Relaxed);
            return Err(UpdateError::DiskFull);
        }
        _ => pending.disk_full.store(0, Ordering::Relaxed),
    }
    installed?;
    log::info!("update: installed, restarting");
    app.restart()
}

/// Windows' `ERROR_HANDLE_DISK_FULL` (39) and `ERROR_DISK_FULL` (112) are reported as other kinds by some calls.
fn no_space(e: &io::Error) -> bool {
    e.kind() == io::ErrorKind::StorageFull || matches!(e.raw_os_error(), Some(39 | 112))
}

/// For the tray menu's click.
pub fn install_in_background(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = install(&app).await {
            log::warn!("{e}");
        }
    });
}
