//! Focus mode at runtime (RF-59): the switch (Settings, the tray and the bar's `focus.set`), the thread that closes
//! games, and the PAC the browsers fetch from Nexus. On start it puts the PC back in line with the saved switch, so a
//! crash while on or off leaves nothing behind. While the test MCP is on everything goes to fakes (RNF-07).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use axum::Router;
use axum::http::header;
use axum::routing::get;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{App, AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::suggestions::{self, SPAN, Suggestion};
use super::{
    GameGuard, ID, PAC_PATH, block_sites, blocked_site, domain_of, pac_script, unblock_sites,
};
use crate::adapters::store::SqlCipherStore;
use crate::adapters::windows::focus::{WinInetProxy, WindowsProcesses};
use crate::core::command::Command;
use crate::core::notifications::FOCUS_CLOSED;
use crate::i18n::text;
use crate::modules::timelog;
use crate::modules::timelog::rules::Exclusions;
use crate::ports::activity::ActivityStore;
use crate::ports::focus::{AutoProxy, Processes};
use crate::ports::{ModuleConnector, Notification, Notifier, PortError};
use crate::settings::{SettingsError, SettingsState};
use crate::testing::TestMcp;
use crate::testing::focus::{FakeProcesses, FakeProxy};

/// `FocusView`, whenever the switch or a list changes.
pub const FOCUS_CHANGED: &str = "focus-changed";
/// Toolhelp's snapshot takes well under a millisecond, so a look every 1.5 s costs next to nothing.
const LOOK_EVERY: Duration = Duration::from_millis(1500);
/// A page makes many requests and reloads: one notice per site in this time.
const TELL_AGAIN: Duration = Duration::from_secs(600);

pub struct FocusState {
    guard: Mutex<GameGuard>,
    port: u16,
    /// Part of the PAC's address: a new one makes the browsers fetch the list again.
    version: AtomicU64,
    sites_blocked: AtomicBool,
    /// When each blocked site was last told.
    told: Mutex<HashMap<String, Instant>>,
    processes: Arc<dyn Processes>,
    proxy: Arc<dyn AutoProxy>,
    fake_processes: Arc<FakeProcesses>,
    fake_proxy: Arc<FakeProxy>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusView {
    on: bool,
    games: Vec<String>,
    sites: Vec<String>,
    /// On, but the person's own proxy is set: websites aren't blocked.
    sites_blocked: bool,
}

/// After the settings, the store and the notifier.
pub fn setup(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    // Where the PAC sends the blocked sites: every request is refused, and its site told.
    let gate = std::net::TcpListener::bind("127.0.0.1:0")?;
    gate.set_nonblocking(true)?;
    let gate_port = gate.local_addr()?.port();
    let handle = app.handle().clone();
    let router = Router::new().route(
        PAC_PATH,
        get(move || {
            let sites = handle.state::<SettingsState>().get().focus.sites;
            async move {
                (
                    [(header::CONTENT_TYPE, "application/x-ns-proxy-autoconfig")],
                    pac_script(&sites, gate_port),
                )
            }
        }),
    );
    tauri::async_runtime::spawn(async move {
        let served = match tokio::net::TcpListener::from_std(listener) {
            Ok(listener) => axum::serve(listener, router).await,
            Err(e) => Err(e),
        };
        if let Err(e) = served {
            log::error!("focus: the PAC server stopped: {e}");
        }
    });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let gate = match tokio::net::TcpListener::from_std(gate) {
            Ok(gate) => gate,
            Err(e) => return log::error!("focus: the blocking port did not start: {e}"),
        };
        loop {
            let mut stream = match gate.accept().await {
                Ok((stream, _)) => stream,
                Err(e) => {
                    log::warn!("focus: a blocked request was not read: {e}");
                    continue;
                }
            };
            let handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                let mut request = [0u8; 1024];
                let read =
                    tokio::time::timeout(Duration::from_secs(5), stream.read(&mut request)).await;
                let sites = handle.state::<SettingsState>().get().focus.sites;
                if let Some(site) = blocked_site(
                    &request[..read.ok().and_then(Result::ok).unwrap_or(0)],
                    &sites,
                ) {
                    tell_blocked(&handle, &site);
                }
                let _ = stream
                    .write_all(
                        b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    )
                    .await;
            });
        }
    });
    app.manage(FocusState {
        guard: Mutex::default(),
        port,
        version: AtomicU64::new(now_ms()),
        sites_blocked: AtomicBool::new(false),
        told: Mutex::default(),
        processes: Arc::new(WindowsProcesses),
        proxy: Arc::new(WinInetProxy),
        fake_processes: Arc::default(),
        fake_proxy: Arc::default(),
    });
    apply(app.handle());
    let handle = app.handle().clone();
    std::thread::spawn(move || watch(handle));
    Ok(())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn testing(app: &AppHandle) -> bool {
    app.try_state::<TestMcp>().is_some_and(|t| t.testing())
}

impl FocusState {
    fn processes(&self, testing: bool) -> Arc<dyn Processes> {
        if testing {
            self.fake_processes.clone()
        } else {
            self.processes.clone()
        }
    }

    fn proxy(&self, testing: bool) -> Arc<dyn AutoProxy> {
        if testing {
            self.fake_proxy.clone()
        } else {
            self.proxy.clone()
        }
    }

    fn pac_url(&self) -> String {
        let version = self.version.load(Ordering::Relaxed);
        format!("http://127.0.0.1:{}{PAC_PATH}?v={version}", self.port)
    }
}

/// Closes games while on. A test run starting or ending puts the real PC back in line with the switch.
fn watch(app: AppHandle) {
    let mut was_testing = false;
    log::info!("focus: game watch started");
    loop {
        std::thread::sleep(LOOK_EVERY);
        let testing = testing(&app);
        let state = app.state::<FocusState>();
        if testing != was_testing {
            was_testing = testing;
            state.guard.lock().unwrap().reset();
            apply(&app);
        }
        let focus = app.state::<SettingsState>().get().focus;
        let processes = state.processes(testing);
        let closed = state.guard.lock().unwrap().tick(processes.as_ref(), &focus);
        for game in closed {
            log::info!("focus: closed a game");
            notify(&app, &game);
        }
    }
}

fn notify(app: &AppHandle, game: &str) {
    toast(app, text("focus.closed").replace("{{game}}", game));
}

/// «Focus mode: blocked tiktok.com», once per site in `TELL_AGAIN`.
fn tell_blocked(app: &AppHandle, site: &str) {
    let now = Instant::now();
    let state = app.state::<FocusState>();
    let mut told = state.told.lock().unwrap();
    if told
        .get(site)
        .is_some_and(|at| now.duration_since(*at) < TELL_AGAIN)
    {
        return;
    }
    told.insert(site.to_string(), now);
    drop(told);
    log::info!("focus: blocked a site");
    toast(app, text("focus.blocked").replace("{{site}}", site));
}

/// A notice of focus mode, under its notification switch.
fn toast(app: &AppHandle, body: String) {
    let Some(notifier) = app.try_state::<Arc<dyn Notifier>>() else {
        return;
    };
    let notification = Notification {
        kind: FOCUS_CLOSED.to_string(),
        title: text("app.name"),
        body,
        actions: Vec::new(),
    };
    if let Err(e) = notifier.notify(notification) {
        log::warn!("focus: notification not shown: {e}");
    }
}

/// Puts the browsers' proxy in line with the switch and tells the UI and the tray.
fn apply(app: &AppHandle) {
    let state = app.state::<FocusState>();
    let on = app.state::<SettingsState>().get().focus.on;
    let proxy = state.proxy(testing(app));
    let blocked = if on {
        block_sites(proxy.as_ref(), &state.pac_url())
    } else {
        unblock_sites(proxy.as_ref()).map(|()| false)
    };
    let blocked = blocked.unwrap_or_else(|e| {
        log::warn!("focus: proxy settings not changed: {e}");
        false
    });
    if on && !blocked {
        log::warn!("focus: websites not blocked, the person's own proxy is set");
    }
    state.sites_blocked.store(blocked, Ordering::Relaxed);
    if let Err(e) = app.emit(FOCUS_CHANGED, view(app)) {
        log::warn!("focus change not sent: {e}");
    }
    crate::tray::refresh(app);
}

pub fn view(app: &AppHandle) -> FocusView {
    let focus = app.state::<SettingsState>().get().focus;
    FocusView {
        on: focus.on,
        games: focus.games,
        sites: focus.sites,
        sites_blocked: app
            .state::<FocusState>()
            .sites_blocked
            .load(Ordering::Relaxed),
    }
}

pub fn is_on(app: &AppHandle) -> bool {
    app.state::<SettingsState>().get().focus.on
}

pub fn set(app: &AppHandle, on: bool) -> Result<(), SettingsError> {
    let saved = app.state::<SettingsState>().update(|s| s.focus.on = on);
    log::info!("focus mode {}", if on { "on" } else { "off" });
    apply(app);
    saved
}

/// Trimmed, without repeats; each website as its domain.
pub fn set_lists(
    app: &AppHandle,
    games: Vec<String>,
    sites: Vec<String>,
) -> Result<(), SettingsError> {
    let mut clean_games: Vec<String> = Vec::new();
    for game in games.iter().map(|g| g.trim()).filter(|g| !g.is_empty()) {
        if !clean_games.iter().any(|g| g.eq_ignore_ascii_case(game)) {
            clean_games.push(game.to_string());
        }
    }
    let mut clean_sites: Vec<String> = Vec::new();
    for site in sites.iter().map(String::as_str).filter_map(domain_of) {
        if !clean_sites.contains(&site) {
            clean_sites.push(site);
        }
    }
    let saved = app.state::<SettingsState>().update(|s| {
        s.focus.games = clean_games;
        s.focus.sites = clean_sites;
    });
    let state = app.state::<FocusState>();
    state.guard.lock().unwrap().reset();
    state.version.store(now_ms(), Ordering::Relaxed);
    apply(app);
    saved
}

/// The sites of the last 14 days in TimeLog's local events, most time first. None while TimeLog is off: its events
/// are only read with the module on, as they are only recorded then.
pub fn suggestions(app: &AppHandle) -> Result<Option<Vec<Suggestion>>, PortError> {
    if !timelog::runtime::enabled(app) {
        return Ok(None);
    }
    let to = SystemTime::now();
    let since = to - SPAN;
    let store = app.state::<Arc<SqlCipherStore>>();
    let events = store.between(since, to)?;
    let rules = app
        .path()
        .app_config_dir()
        .map_err(|e| PortError::Failed(e.to_string()))?
        .join("rules/timelog/exclude.txt");
    Ok(Some(suggestions::suggest(
        &events,
        since,
        &Exclusions::load(&rules),
    )))
}

/// The bar's `focus.set` («modo enfoque on»), confirmed on its card like any other command.
pub struct FocusConnector(pub AppHandle);

#[async_trait]
impl ModuleConnector for FocusConnector {
    fn module(&self) -> &'static str {
        ID
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        let on = command.payload["on"]
            .as_bool()
            .ok_or_else(|| PortError::Failed("focus.set without `on`".into()))?;
        set(&self.0, on).map_err(|e| PortError::Failed(e.to_string()))?;
        Ok(json!({ "on": on }))
    }
}
