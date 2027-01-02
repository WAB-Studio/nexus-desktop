//! Updates (RNF-14): signed releases from GitHub, downloaded quietly. One installs by itself only when Nexus can close:
//! it is in the tray and nothing is under way (`can_close`). Opened by the person, Nexus updates before its window does.
//! With the window open only a click installs. A dev build (`tauri:dev`, debug) never checks or installs: the release
//! would replace it.

use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::json;
use tauri::async_runtime::{JoinHandle, spawn};
use tauri::webview::PageLoadEvent;
use tauri::{App, AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use tokio::sync::{Mutex, watch};
use tokio::time::{sleep, timeout};

use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::download::no_space;
use crate::core::outbox::Outbox;
use crate::i18n::text;
use crate::modules::studyaid::{saves, worker};
use crate::settings::{self, SettingsState};
use crate::{claude_code, dictation, main_window, tray};

const EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// After a check that failed: the PC may just have started, with no network yet.
const RETRY: Duration = Duration::from_secs(5 * 60);
/// After a download that failed: the installer comes whole each time.
const RETRY_DOWNLOAD: Duration = Duration::from_secs(60 * 60);
/// A version that closed Nexus, or tried to, does it again by itself after this, in seconds.
const TRY_AGAIN: u64 = 24 * 60 * 60;
/// A check that takes longer fails, so Settings never stays on "Looking for updates…".
const CHECK_LIMIT: Duration = Duration::from_secs(30);
/// A stalled connection fails the check or the download instead of stopping every later check until a restart.
const STALL: Duration = Duration::from_secs(30);
/// A downloaded update looks this often whether Nexus can close.
const LOOK: Duration = Duration::from_secs(5);
/// What the person who opens Nexus waits for: a check, which takes 0.5 to 1 s, and a download that moves.
const START_CHECK: Duration = Duration::from_secs(3);
const START_STALL: Duration = Duration::from_secs(5);
const START_DOWNLOAD: Duration = Duration::from_secs(60);
/// What the student wrote and studyAid's server doesn't have yet: kept on this PC anyway.
const FLUSH: Duration = Duration::from_secs(10);
/// Where a release's installer may come from: GitHub, over https. The plugin only warns on a plain-http download
/// and takes any host; the signature still protects the bytes, but nothing else should be fetched.
const HOSTS: [&str; 2] = ["github.com", "api.github.com"];
/// The small window that says Nexus is updating, and its event: the percent downloaded.
const UPDATING: &str = "updating";
const PROGRESS: &str = "update-progress";
/// To the window, the version of an update that is here.
const READY: &str = "update-ready";

type Found = Result<Option<Update>, UpdateError>;

#[derive(Default)]
struct Pending {
    /// Downloaded and verified: only closing Nexus is left. Held while one downloads.
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    /// The percent downloaded.
    progress: watch::Sender<usize>,
    /// Why the last download or install didn't work.
    failure: std::sync::Mutex<Option<UpdateError>>,
    /// This start's update, if there was one, is no longer about to close Nexus.
    settled: watch::Sender<bool>,
}

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum UpdateError {
    #[error("no update to install")]
    NoUpdate,
    #[error("a meeting is recording")]
    Recording,
    #[error("studyAid's agents are working")]
    Studying,
    #[error("Nexus is in the middle of something")]
    Busy,
    #[error("not enough disk space for the update")]
    DiskFull,
    #[error("update: {0}")]
    #[serde(rename = "update_failed")]
    Failed(String),
    #[error("a dev build doesn't update")]
    DevBuild,
}

impl From<Error> for UpdateError {
    fn from(e: Error) -> Self {
        match e {
            Error::Io(e) if no_space(&e) => Self::DiskFull,
            e => Self::Failed(e.to_string()),
        }
    }
}

/// This start's check, which runs while the rest gets ready (RNF-03).
pub fn look(app: &App) -> JoinHandle<Found> {
    app.manage(Pending::default());
    let app = app.handle().clone();
    spawn(async move { find(&app).await })
}

/// `opens`: the person opened Nexus, and its window waits for the update. Else it started in the tray.
pub fn setup(app: &App, look: JoinHandle<Found>, opens: bool) {
    let app = app.handle().clone();
    spawn(async move {
        let mut found = match timeout(START_CHECK, look).await {
            Ok(Ok(found)) => found,
            _ => Err(UpdateError::Failed("the first check took too long".into())),
        };
        if opens {
            if let Ok(Some(update)) = &found
                && let Err(e) = update_first(&app, update.clone()).await
            {
                log::warn!("{e}");
            }
            main_window::open(&app);
            if let Some(window) = app.get_webview_window(UPDATING) {
                let _ = window.destroy();
            }
        }
        let settled = &app.state::<Pending>().settled;
        settled.send_replace(opens || cfg!(debug_assertions));
        if cfg!(debug_assertions) {
            return;
        }
        loop {
            let wait = match found {
                Ok(None) => EVERY,
                Ok(Some(update)) => match fetch(&app, update).await {
                    Ok(()) => EVERY,
                    Err(e) => {
                        log::warn!("{e}");
                        RETRY_DOWNLOAD
                    }
                },
                Err(e) => {
                    log::warn!("{e}");
                    RETRY
                }
            };
            let checked = Instant::now();
            while checked.elapsed() < wait {
                // First, for a window that is opening to be there.
                sleep(LOOK).await;
                if can_close(&app) {
                    flush(&app).await;
                    if can_close(&app)
                        && let Err(e) = restart(&app, false).await
                    {
                        log::warn!("{e}");
                    }
                }
                settled.send_replace(true);
            }
            found = find(&app).await;
        }
    });
}

/// What this start's update would cut waits for this before it starts by itself, for as long as a start may wait.
pub(crate) async fn settled(app: &AppHandle) {
    let mut settled = app.state::<Pending>().settled.subscribe();
    let settled = settled.wait_for(|settled| *settled);
    let _ = timeout(START_CHECK + START_DOWNLOAD, settled).await;
}

/// Downloads and installs it behind a small window that says so. It answers, for Nexus to open as it is, when the
/// download fails, stalls or takes too long; the download goes on.
async fn update_first(app: &AppHandle, update: Update) -> Result<(), UpdateError> {
    if tried(app, &update.version) {
        return Ok(());
    }
    if let Err(e) = show_updating(app, &update.version) {
        log::warn!("the update's window not shown: {e}");
    }
    let mut progress = app.state::<Pending>().progress.subscribe();
    let handle = app.clone();
    let mut download = spawn(async move { fetch(&handle, update).await });
    let slow = |_| UpdateError::Failed("the download is slow: Nexus opens as it is".into());
    let arrived = async {
        loop {
            tokio::select! {
                arrived = &mut download => {
                    return arrived.unwrap_or_else(|e| Err(UpdateError::Failed(e.to_string())));
                }
                moved = timeout(START_STALL, progress.changed()) => {
                    let _ = moved.map_err(slow)?;
                    let _ = app.emit_to(UPDATING, PROGRESS, *progress.borrow_and_update());
                }
            }
        }
    };
    timeout(START_DOWNLOAD, arrived).await.map_err(slow)??;
    flush(app).await;
    // Opened meanwhile, from the tray or by a second launch.
    match app.get_window(main_window::LABEL) {
        Some(_) => Ok(()),
        None => restart(app, true).await,
    }
}

/// The page is a notice's (`ui/notice/Notice.tsx`).
fn show_updating(app: &AppHandle, version: &str) -> tauri::Result<()> {
    let title = text("app.updating").replace("{{version}}", version);
    let notice = json!({ "title": title, "progress": true });
    WebviewWindowBuilder::new(app, UPDATING, WebviewUrl::App("notice.html".into()))
        .title(text("app.name"))
        .inner_size(404.0, 120.0)
        .center()
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .visible(false)
        .initialization_script(format!("window.__NEXUS_NOTICE__ = {notice};"))
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Finished
                && let Err(e) = window.show()
            {
                log::warn!("the update's window not shown: {e}");
            }
        })
        .build()?;
    Ok(())
}

/// Whether Nexus can close now to update by itself: one is here, nothing of Nexus is on screen, nothing is under
/// way and nobody uses studyAid, which a phone may too.
fn can_close(app: &AppHandle) -> bool {
    ready(app).is_some_and(|version| !tried(app, &version))
        && !on_screen(app)
        && under_way(app).is_none()
        && !worker::in_use(app)
}

/// One that doesn't install would close Nexus again and again: meanwhile it is the person's click.
fn tried(app: &AppHandle, version: &str) -> bool {
    let tried = app.state::<SettingsState>().get().update_tried;
    tried.is_some_and(|(of, at)| of == version && now().abs_diff(at) < TRY_AGAIN)
}

fn now() -> u64 {
    chrono::Utc::now().timestamp().max(0) as u64
}

async fn flush(app: &AppHandle) {
    let _ = timeout(FLUSH, saves::flush(app, None)).await;
}

/// Its window, minimized too, the bar or any other.
fn on_screen(app: &AppHandle) -> bool {
    (app.windows().values()).any(|window| window.is_visible().unwrap_or(false))
}

/// What closing Nexus now would cut.
pub(crate) fn under_way(app: &AppHandle) -> Option<UpdateError> {
    let sending = || app.state::<std::sync::Arc<Outbox>>().sending();
    let claude = || app.state::<ClaudeInterpreter>().working() || claude_code::now(app).updating;
    match () {
        () if recording(app) => Some(UpdateError::Recording),
        () if !worker::under_way(app).is_empty() => Some(UpdateError::Studying),
        () if dictation::is_recording(app) || sending() || claude() => Some(UpdateError::Busy),
        () => None,
    }
}

/// A meeting (RF-28).
pub(crate) fn recording(app: &AppHandle) -> bool {
    use crate::modules::meetings::{overview::Stage, runtime};
    app.try_state::<runtime::MeetingsState>().is_some()
        && runtime::current(app)
            .iter()
            .any(|m| matches!(m.stage, Stage::Recording { .. }))
}

/// The newer release, if there is one.
async fn find(app: &AppHandle) -> Found {
    if cfg!(debug_assertions) {
        return Err(UpdateError::DevBuild);
    }
    let checker = app
        .updater_builder()
        .configure_client(|client| client.connect_timeout(STALL).read_timeout(STALL))
        .build()?;
    let update = timeout(CHECK_LIMIT, checker.check())
        .await
        .map_err(|_| UpdateError::Failed("the update check took over 30 s".into()))??;
    match &update {
        Some(update) => {
            trusted(&update.download_url)?;
            log::info!("update: v{} available", update.version);
        }
        None => log::info!("update: up to date"),
    }
    Ok(update)
}

/// For Settings: the newer version, and why the last try to have it failed.
pub async fn check(app: &AppHandle) -> Result<(Option<String>, Option<UpdateError>), UpdateError> {
    let version = find(app).await?.map(|update| update.version);
    let failure = app.state::<Pending>().failure.lock().unwrap().clone();
    Ok((version, failure))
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

/// Downloads and verifies it, unless it is here already, and says it is.
async fn fetch(app: &AppHandle, update: Update) -> Result<(), UpdateError> {
    let pending = app.state::<Pending>();
    let version = update.version.clone();
    {
        let mut ready = pending.ready.lock().await;
        if ready
            .as_ref()
            .is_some_and(|(here, _)| here.version == version)
        {
            return Ok(());
        }
        let mut got = 0;
        let progress = |chunk, size: Option<u64>| {
            got += chunk;
            let percent = got * 100 / size.map_or(usize::MAX, |size| size.max(1) as usize);
            pending
                .progress
                .send_if_modified(|last| std::mem::replace(last, percent) != percent);
        };
        let installer = kept_failure(&pending, update.download(progress, || {}).await)?;
        *ready = Some((update, installer));
    }
    log::info!("update: v{version} is here");
    tray::refresh(app);
    // A window that is closed asks when it opens.
    let _ = app.emit(READY, version);
    Ok(())
}

fn kept_failure<T>(pending: &Pending, done: Result<T, Error>) -> Result<T, UpdateError> {
    let done = done.map_err(UpdateError::from);
    *pending.failure.lock().unwrap() = done.as_ref().err().cloned();
    done
}

/// The version that is here and only waits for Nexus to close.
pub fn ready(app: &AppHandle) -> Option<String> {
    let pending = app.state::<Pending>();
    let ready = pending.ready.try_lock().ok()?;
    Some(ready.as_ref()?.0.version.clone())
}

/// The person's click: now, unless it would cut something.
pub async fn install(app: &AppHandle) -> Result<(), UpdateError> {
    if let Some(busy) = under_way(app) {
        return Err(busy);
    }
    match find(app).await {
        Ok(Some(update)) => fetch(app, update).await?,
        Ok(None) => return Err(UpdateError::NoUpdate),
        Err(e) if ready(app).is_none() => return Err(e),
        // With no connection, the one that is here.
        Err(e) => log::warn!("{e}"),
    }
    flush(app).await;
    restart(app, on_screen(app)).await
}

/// After the ones Nexus started with, for the new version; `/S` is the installer's, which then shows nothing.
pub fn installer_args(window: bool) -> &'static [&'static str] {
    match window {
        true => &[settings::WINDOW_ARG],
        false => &[settings::AUTOSTART_ARG, "/S"],
    }
}

/// The installer closes Nexus and opens the new version as `window` says: with its own progress in sight and then the
/// window, or silently in the tray.
async fn restart(app: &AppHandle, window: bool) -> Result<(), UpdateError> {
    let pending = app.state::<Pending>();
    let ready = pending.ready.lock().await;
    let (update, installer) = ready.as_ref().ok_or(UpdateError::NoUpdate)?;
    // What began meanwhile isn't cut either.
    if let Some(busy) = under_way(app) {
        return Err(busy);
    }
    let version = &update.version;
    log::info!("update: installing v{version}");
    let tried = Some((version.clone(), now()));
    let noted = (app.state::<SettingsState>()).update(|s| s.update_tried = tried);
    noted.map_err(|e| UpdateError::Failed(e.to_string()))?;
    let args = installer_args(window);
    let install = || {
        let updater = app.updater_builder().installer_args(args).build()?;
        let update = updater.restore_update(update.raw_json.clone())?;
        update.ok_or(Error::ReleaseNotFound)?.install(installer)
    };
    if let Err(e) = kept_failure(&pending, install()) {
        if app.tray_by_id(tray::ID).is_some() {
            return Err(e);
        }
        // Windows refused the installer once Nexus had taken down its icon and its windows.
        log::warn!("{e}");
    }
    app.restart()
}

/// For the tray menu's click.
pub fn install_in_background(app: &AppHandle) {
    let app = app.clone();
    spawn(async move {
        if let Err(e) = install(&app).await {
            log::warn!("{e}");
        }
    });
}
