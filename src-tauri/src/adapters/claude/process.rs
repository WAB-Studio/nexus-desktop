//! The sidecar process: started on the first phrase, kept warm while the user keeps typing and
//! stopped after `IDLE` so Nexus at rest stays light (RNF-02).

use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;
use tokio::time::{Instant, sleep, timeout};

use serde::Serialize;

use super::protocol::{Outcome, Response};
use super::stderr::{Stderr, failure_line};
use crate::ports::PortError;

const IDLE: Duration = Duration::from_secs(5 * 60);
/// Time for the sidecar to close its waiting Claude Code process before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(5);

pub type Slot = Arc<Mutex<Option<Sidecar>>>;

pub struct Sidecar {
    child: Child,
    stdin: ChildStdin,
    stdout: Lines<BufReader<ChildStdout>>,
    stderr: Stderr,
    last_used: Instant,
    /// The wall clock at `last_used`: after the PC slept, the idle stop may not have run (its timer can stand
    /// still while asleep) and the process holds a connection that died with the network.
    last_used_at: SystemTime,
}

impl Sidecar {
    fn start(node: &Path, script: &Path) -> Result<Self, PortError> {
        let mut command = Command::new(node);
        command
            .arg(script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashing up.
        let mut child = command.spawn().map_err(|e| {
            PortError::Unavailable(format!(
                "sidecar did not start ({} {}): {e}",
                node.display(),
                script.display()
            ))
        })?;
        let stderr = Stderr::default();
        stderr.follow(child.stderr.take().expect("piped stderr"));
        Ok(Self {
            stdin: child.stdin.take().expect("piped stdin"),
            stdout: BufReader::new(child.stdout.take().expect("piped stdout")).lines(),
            stderr,
            child,
            last_used: Instant::now(),
            last_used_at: SystemTime::now(),
        })
    }

    async fn ask(&mut self, id: u64, request: &impl Serialize) -> Result<Outcome, PortError> {
        let broken = |code: &str| PortError::Unavailable(code.into());
        let mut line = serde_json::to_string(request).expect("requests always serialize");
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|_| broken("sidecar_io"))?;
        // A reply to an earlier request (one whose caller stopped waiting) is skipped, never taken for this one.
        loop {
            let reply = self
                .stdout
                .next_line()
                .await
                .map_err(|_| broken("sidecar_io"))?
                .ok_or_else(|| broken("sidecar_exited"))?;
            // A stray line (a library printing to stdout) isn't the reply: the real one still comes, within `limit`.
            let response: Response = match serde_json::from_str(&reply) {
                Ok(response) => response,
                Err(e) => {
                    log::warn!("Claude: skipped a line that isn't a reply: {e}");
                    continue;
                }
            };
            if response.id == id {
                return Ok(response.outcome);
            }
            if response.id > id {
                return Err(PortError::Failed("reply_out_of_order".into()));
            }
            log::info!(
                "Claude: skipped the reply to earlier request {}",
                response.id
            );
        }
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
    let stale = guard
        .as_ref()
        .is_some_and(|s| s.last_used_at.elapsed().map_or(true, |since| since >= IDLE));
    if stale && let Some(sidecar) = guard.take() {
        log::info!("Claude: the sidecar idled past its time (the PC slept): starting a fresh one");
        tauri::async_runtime::spawn(sidecar.stop());
    }
    if guard.is_none() {
        match Sidecar::start(node, script) {
            Ok(sidecar) => *guard = Some(sidecar),
            Err(e) => {
                log::warn!("Claude unavailable: {e}");
                return Err(e);
            }
        }
    }
    let sidecar = guard.as_mut().expect("started above");
    let result = match timeout(limit, sidecar.ask(id, request)).await {
        Ok(result) => result,
        Err(_) => Err(PortError::Unavailable("timeout".into())),
    };
    let unavailable = match &result {
        Ok(outcome) => outcome.is_unavailable(),
        Err(e) => matches!(e, PortError::Unavailable(_)),
    };
    // One line per failure, with the cause and never the phrase (RNF-11; `logging` redacts it again).
    let failure = match &result {
        Ok(outcome) => outcome.failure().map(str::to_string),
        Err(
            PortError::Unavailable(code)
            | PortError::Failed(code)
            | PortError::SignInRequired(code),
        ) => Some(code.clone()),
    };
    if let Some(cause) = failure {
        let exit = match sidecar.child.try_wait() {
            Ok(Some(status)) => status.to_string(),
            _ => "running".into(),
        };
        log::warn!(
            "{}",
            failure_line(unavailable, &cause, &exit, &sidecar.stderr)
        );
    }
    if unavailable {
        // The process may be stuck or gone: the next phrase starts a fresh one.
        if let Some(sidecar) = guard.take() {
            tauri::async_runtime::spawn(sidecar.stop());
        }
    } else {
        sidecar.last_used = Instant::now();
        sidecar.last_used_at = SystemTime::now();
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
