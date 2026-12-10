//! The sidecar process: started on the first phrase, kept warm while the user keeps typing and
//! stopped after `IDLE` so Nexus at rest stays light (RNF-02).

use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;
use tokio::time::{Instant, sleep, timeout};

use serde::Serialize;

use super::protocol::{Outcome, Response};
use crate::ports::PortError;

const IDLE: Duration = Duration::from_secs(5 * 60);
/// Time for the sidecar to close its waiting Claude Code process before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(5);

pub type Slot = Arc<Mutex<Option<Sidecar>>>;

pub struct Sidecar {
    child: Child,
    stdin: ChildStdin,
    stdout: Lines<BufReader<ChildStdout>>,
    last_used: Instant,
}

impl Sidecar {
    fn start(node: &Path, script: &Path) -> Result<Self, PortError> {
        let mut command = Command::new(node);
        command
            .arg(script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped());
        #[cfg(windows)]
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashing up.
        let mut child = command
            .spawn()
            .map_err(|e| PortError::Unavailable(format!("sidecar did not start: {e}")))?;
        Ok(Self {
            stdin: child.stdin.take().expect("piped stdin"),
            stdout: BufReader::new(child.stdout.take().expect("piped stdout")).lines(),
            child,
            last_used: Instant::now(),
        })
    }

    async fn ask(&mut self, id: u64, request: &impl Serialize) -> Result<Outcome, PortError> {
        let broken = |e: String| PortError::Unavailable(format!("sidecar: {e}"));
        let mut line = serde_json::to_string(request).expect("requests always serialize");
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| broken(e.to_string()))?;
        let reply = self
            .stdout
            .next_line()
            .await
            .map_err(|e| broken(e.to_string()))?
            .ok_or_else(|| broken("exited".into()))?;
        let response: Response =
            serde_json::from_str(&reply).map_err(|e| PortError::Failed(e.to_string()))?;
        if response.id != id {
            return Err(PortError::Failed("reply to another request".into()));
        }
        Ok(response.outcome)
    }

    /// Closing stdin lets the sidecar close its waiting Claude Code process and exit; killing it
    /// outright would leave that process behind.
    async fn stop(self) {
        let Self {
            mut child, stdin, ..
        } = self;
        drop(stdin);
        if timeout(STOP_GRACE, child.wait()).await.is_err() {
            let _ = child.kill().await;
        }
    }
}

/// One request at a time per slot; past `limit`, Claude is treated as unavailable.
pub async fn ask(
    slot: &Slot,
    node: &Path,
    script: &Path,
    id: u64,
    request: &(impl Serialize + Sync),
    limit: Duration,
) -> Result<Outcome, PortError> {
    let mut guard = slot.lock().await;
    if guard.is_none() {
        *guard = Some(Sidecar::start(node, script)?);
    }
    let sidecar = guard.as_mut().expect("started above");
    let result = match timeout(limit, sidecar.ask(id, request)).await {
        Ok(result) => result,
        Err(_) => Err(PortError::Unavailable("Claude took too long".into())),
    };
    let unavailable = match &result {
        Ok(outcome) => outcome.is_unavailable(),
        Err(e) => matches!(e, PortError::Unavailable(_)),
    };
    if unavailable {
        // The process may be stuck or gone: the next phrase starts a fresh one.
        if let Some(sidecar) = guard.take() {
            tauri::async_runtime::spawn(sidecar.stop());
        }
    } else {
        sidecar.last_used = Instant::now();
        tauri::async_runtime::spawn(stop_when_idle(slot.clone()));
    }
    result
}

async fn stop_when_idle(slot: Slot) {
    sleep(IDLE).await;
    let mut guard = slot.lock().await;
    if guard
        .as_ref()
        .is_some_and(|s| s.last_used.elapsed() >= IDLE)
    {
        guard.take().expect("checked above").stop().await;
    }
}
