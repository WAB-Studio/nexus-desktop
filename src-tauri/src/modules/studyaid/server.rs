//! studyAid runs in WSL with Docker. Its repo's Windows shortcut installs
//! `%LOCALAPPDATA%\studyAid\studyAid-window.ps1` with the WSL distro and the repo's path filled in;
//! Nexus reads them there and starts and stops the app as that window does
//! (`scripts/start.sh --background`, `scripts/stop.sh`).

use std::env;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use regex::Regex;
use serde::Serialize;
use tauri::{App, AppHandle, Manager, Url};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

use super::voice::Voice;
use super::{goals, study_time};
use crate::adapters::windows::app_probe::WindowsAppProbe;
use crate::ports::app_probe::AppProbe;

/// `main_window` names each module's webview `web-<module>`; capabilities/studyaid.json grants it the voice.
const WEBVIEW: &str = "web-studyaid";
/// A first start builds the web and the runners' images: minutes.
const START_TIMEOUT: Duration = Duration::from_secs(600);
/// A cold WSL boot takes seconds; a stuck `wsl.exe` must not hold the server's lock forever.
const WSL_TIMEOUT: Duration = Duration::from_secs(90);
/// How long studyAid keeps running with its view left.
const IDLE: Duration = Duration::from_secs(600);
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// The web's port and its API key, as `scripts/start.sh` finds them. Run in the repo's folder.
const SETTINGS: &str = r#"set -a; [ -f .env ] && . ./.env; set +a
echo "${STUDYAID_WEB_PORT:-5173}"
tr -dc 0-9a-f < "${STUDYAID_TOKEN_FILE:-${XDG_STATE_HOME:-$HOME/.local/state}/studyaid/api-token-${STUDYAID_PORT:-4317}}" 2>/dev/null
echo
"#;

/// The address that gives the webview the API key.
pub const UNLOCK_PATH: &str = "/api/unlock";

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum StudyAidError {
    #[error("studyAid is not installed: {0}")]
    NotInstalled(String),
    #[error("studyAid did not start: {0}")]
    StartFailed(String),
    #[error("something else answers on studyAid's port {0}")]
    PortTaken(u16),
}

/// Held through a whole start, so two opens never start it twice.
#[derive(Default)]
pub struct Server(Mutex<State>);

#[derive(Default)]
struct State {
    running: Option<Running>,
    /// When its view was left; cleared when it shows again.
    left_at: Option<Instant>,
}

struct Running {
    /// What the webview opens: the address that gives it the API key, then the app.
    url: Url,
    /// Its web's root, to check it still answers.
    web: Url,
    /// Its API key, to read its study sessions (RF-45) and goals (RF-60); empty before its first start.
    key: String,
    install: Install,
}

struct Install {
    distro: String,
    repo: String,
}

pub fn setup(app: &App) {
    app.manage(Server::default());
}

/// Its web's root and API key while it runs, to read its study sessions (RF-45).
pub async fn api(app: &AppHandle) -> Option<(Url, String)> {
    let server = app.state::<Server>();
    let state = server.0.lock().await;
    state
        .running
        .as_ref()
        .map(|r| (r.web.clone(), r.key.clone()))
}

/// studyAid's address, starting it first if it isn't running.
pub async fn start(app: &AppHandle) -> Result<Url, StudyAidError> {
    let server = app.state::<Server>();
    let mut state = server.0.lock().await;
    state.left_at = None;
    // Kept only while it still answers: WSL or Docker may have stopped it since.
    if let Some(running) = &state.running {
        if answers(&running.web).await {
            return Ok(running.url.clone());
        }
        log::info!("studyAid stopped answering: starting it again");
        if let Some(running) = state.running.take() {
            running.install.stop_and_wait().await;
        }
    }
    let install = Install::find()?;
    let (port, _) = install.settings().await?;
    let web = Url::parse(&format!("http://127.0.0.1:{port}/")).expect("valid address");
    // The key and the voice go only to a web Nexus starts itself: any local process could be listening on the port
    // (RNF-08). A studyAid started from its own shortcut stops here and starts again below; anything else keeps it.
    if answers(&web).await {
        log::info!("studyAid's port already answers: stopping it to start it from Nexus");
        install.stop_and_wait().await;
        if !gone(&web).await {
            return Err(StudyAidError::PortTaken(port));
        }
    }
    start_docker();
    // Shown in Nexus's window: studyAid's start must not also open it in the browser (RF-34).
    let start = install.wsl(&[
        "env",
        "STUDYAID_NO_BROWSER=1",
        "bash",
        "scripts/start.sh",
        "--background",
    ]);
    let child = tokio::process::Command::from(start)
        .spawn()
        .map_err(|e| StudyAidError::NotInstalled(format!("wsl.exe: {e}")))?;
    // A failed start leaves nothing running.
    if let Err(e) = wait_until_up(&web, child).await {
        install.stop();
        return Err(e);
    }
    // start.sh writes the key before the server starts.
    let (_, key) = install.settings().await?;
    let url = match key.len() {
        64 => web
            .join(&format!("{}?token={key}", &UNLOCK_PATH[1..]))
            .expect("valid path"),
        _ => web.clone(),
    };
    log::info!("studyAid running");
    // What was studied while Nexus wasn't reading (its own shortcut, a stop before a session ended).
    let (handle, read_web, read_key) = (app.clone(), web.clone(), key.clone());
    tauri::async_runtime::spawn(async move {
        study_time::sync(&handle, &read_web, &read_key).await;
        goals::sync(&handle, &read_web, &read_key).await;
    });
    state.running = Some(Running {
        url: url.clone(),
        web,
        key,
        install,
    });
    Ok(url)
}

/// Its view was left: studyAid stops unless it shows again within `IDLE`.
pub fn left(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        {
            let server = app.state::<Server>();
            let mut state = server.0.lock().await;
            if state.running.is_none() || state.left_at.is_some() {
                return;
            }
            state.left_at = Some(Instant::now());
        }
        tokio::time::sleep(IDLE).await;
        let server = app.state::<Server>();
        let idle = server
            .0
            .lock()
            .await
            .left_at
            .is_some_and(|at| at.elapsed() >= IDLE);
        if idle {
            stop(&app).await;
        }
    });
}

/// The window closed, the view idled or the module was turned off: its webview and any dictation go too.
pub async fn stop(app: &AppHandle) {
    let server = app.state::<Server>();
    let Some(running) = server.0.lock().await.running.take() else {
        return;
    };
    if let Some(webview) = app.get_webview(WEBVIEW)
        && let Err(e) = webview.close()
    {
        log::warn!("studyAid: its view not closed: {e}");
    }
    if let Some(voice) = app.try_state::<Voice>() {
        voice.cancel();
    }
    // The last session so far, before studyAid goes; one still open is read again next time, under the same id.
    study_time::sync(app, &running.web, &running.key).await;
    // What this sitting closed, so the reminder doesn't count it as missing.
    goals::sync(app, &running.web, &running.key).await;
    running.install.stop();
}

/// Nexus quits: nothing can be awaited.
pub fn stop_on_exit(app: &AppHandle) {
    let server = app.state::<Server>();
    let install = match server.0.try_lock() {
        Ok(mut state) => state.running.take().map(|r| r.install),
        // A start under way: stop.sh stops it too.
        Err(_) => Install::find().ok(),
    };
    if let Some(install) = install {
        install.stop();
    }
}

impl Install {
    fn find() -> Result<Self, StudyAidError> {
        let script = env::var_os("LOCALAPPDATA")
            .map(|dir| PathBuf::from(dir).join(r"studyAid\studyAid-window.ps1"))
            .ok_or_else(|| StudyAidError::NotInstalled("no LOCALAPPDATA".into()))
            .and_then(|path| {
                std::fs::read_to_string(&path)
                    .map_err(|e| StudyAidError::NotInstalled(format!("{}: {e}", path.display())))
            })?;
        let value = |name: &str| {
            Regex::new(&format!(r"(?m)^\${name} = '([^']+)'"))
                .expect("valid pattern")
                .captures(&script)
                .map(|found| found[1].to_string())
        };
        match (value("Distro"), value("Repo")) {
            (Some(distro), Some(repo)) => Ok(Self { distro, repo }),
            _ => Err(StudyAidError::NotInstalled(
                "its shortcut's script names no distro or repo".into(),
            )),
        }
    }

    /// A command in WSL at the repo, with no console window. A std one: `stop_on_exit` runs outside tokio.
    fn wsl(&self, args: &[&str]) -> Command {
        let mut command = Command::new("wsl.exe");
        command
            .args(["-d", &self.distro, "--cd", &self.repo, "--exec"])
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        command
    }

    /// The web's port and the API key (empty before the first start). The script goes on stdin:
    /// nothing is quoted through wsl.exe's command line.
    async fn settings(&self) -> Result<(u16, String), StudyAidError> {
        let missing = |e: String| StudyAidError::NotInstalled(format!("WSL {}: {e}", self.distro));
        let mut command = self.wsl(&["bash", "-s"]);
        command.stdin(Stdio::piped()).stdout(Stdio::piped());
        let mut child = tokio::process::Command::from(command)
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| missing(e.to_string()))?;
        let mut stdin = child.stdin.take().expect("piped stdin");
        stdin
            .write_all(SETTINGS.as_bytes())
            .await
            .map_err(|e| missing(e.to_string()))?;
        drop(stdin);
        let output = tokio::time::timeout(WSL_TIMEOUT, child.wait_with_output())
            .await
            .map_err(|_| missing("wsl.exe did not answer".into()))?
            .map_err(|e| missing(e.to_string()))?;
        let text = String::from_utf8_lossy(&output.stdout);
        let mut lines = text.lines();
        let port = lines
            .next()
            .and_then(|line| line.trim().parse().ok())
            .ok_or_else(|| missing(format!("no repo at {}", self.repo)))?;
        Ok((port, lines.next().unwrap_or_default().trim().to_string()))
    }

    /// Waited for, so it can't stop a start that follows.
    async fn stop_and_wait(&self) {
        let stop = self.wsl(&["bash", "scripts/stop.sh"]);
        let mut stop = tokio::process::Command::from(stop);
        match tokio::time::timeout(WSL_TIMEOUT, stop.kill_on_drop(true).status()).await {
            Ok(Ok(status)) if status.success() => log::info!("studyAid stopped"),
            Ok(Ok(status)) => log::warn!("studyAid stop script ended with {status}"),
            Ok(Err(e)) => log::warn!("studyAid stop script not run: {e}"),
            Err(_) => log::warn!("studyAid stop script timed out"),
        }
    }

    /// Fire and forget: it outlives Nexus when it quits.
    fn stop(&self) {
        if let Err(e) = self.wsl(&["bash", "scripts/stop.sh"]).spawn() {
            log::warn!("studyAid not stopped: {e}");
        }
    }
}

/// start.sh waits for Docker but doesn't start it; studyAid's window does, and so does Nexus.
fn start_docker() {
    let running = WindowsAppProbe.snapshot().is_ok_and(|snapshot| {
        snapshot
            .processes
            .iter()
            .any(|p| p.name.eq_ignore_ascii_case("Docker Desktop.exe"))
    });
    let Some(program_files) = env::var_os("ProgramFiles") else {
        return;
    };
    let docker = PathBuf::from(program_files).join(r"Docker\Docker\Docker Desktop.exe");
    if !running
        && docker.exists()
        && let Err(e) = Command::new(docker).spawn()
    {
        log::warn!("Docker Desktop not started: {e}");
    }
}

async fn wait_until_up(web: &Url, mut start: tokio::process::Child) -> Result<(), StudyAidError> {
    let deadline = Instant::now() + START_TIMEOUT;
    loop {
        if answers(web).await {
            return Ok(());
        }
        // Exiting cleanly only means another start was under way: keep waiting for the web.
        if let Ok(Some(status)) = start.try_wait()
            && !status.success()
        {
            return Err(StudyAidError::StartFailed(format!(
                "scripts/start.sh ended with {status}; its log is in WSL at ~/.local/state/studyaid/start.log"
            )));
        }
        if Instant::now() >= deadline {
            return Err(StudyAidError::StartFailed("the web never answered".into()));
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

/// The web stopped answering within a few seconds of stop.sh's TERM.
async fn gone(web: &Url) -> bool {
    for _ in 0..10 {
        if !answers(web).await {
            return true;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    false
}

/// At 127.0.0.1: WSL forwards it, not always `::1`.
async fn answers(web: &Url) -> bool {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .expect("http client");
    client
        .get(web.clone())
        .send()
        .await
        .is_ok_and(|response| response.status().is_success())
}
