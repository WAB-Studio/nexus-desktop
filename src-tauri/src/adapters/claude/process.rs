//! The sidecar process: started on the first phrase, kept warm while the user keeps typing and
//! stopped after `IDLE` so Nexus at rest stays light (RNF-02).

use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, SystemTime};

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};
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
    stderr: Stderr,
    last_used: Instant,
    /// The wall clock at `last_used`: after the PC slept, the idle stop may not have run (its timer can stand
    /// still while asleep) and the process holds a connection that died with the network.
    last_used_at: SystemTime,
}

/// The first line, the first line naming an error, and the latest line the sidecar (or Claude Code through it)
/// wrote to stderr, for the log (RNF-11). It is always read: a full pipe would block the process.
#[derive(Clone, Default)]
struct Stderr(Arc<StdMutex<StderrLines>>);

/// First line, first error line, latest line.
type StderrLines = (Option<String>, Option<String>, Option<String>);

impl Stderr {
    fn follow(&self, pipe: ChildStderr) {
        let lines = self.0.clone();
        tauri::async_runtime::spawn(async move {
            let mut pipe = BufReader::new(pipe).lines();
            while let Ok(Some(line)) = pipe.next_line().await {
                let line = line.trim().to_string();
                if line.is_empty() {
                    continue;
                }
                let mut lines = lines.lock().unwrap();
                if lines.0.is_none() {
                    lines.0 = Some(line);
                } else {
                    if lines.1.is_none() && line.contains("Error") {
                        lines.1 = Some(line.clone());
                    }
                    lines.2 = Some(line);
                }
            }
        });
    }

    fn summary(&self) -> String {
        let lines = self.0.lock().unwrap();
        let parts: Vec<&String> = [&lines.0, &lines.1, &lines.2]
            .into_iter()
            .flatten()
            .collect();
        match parts.is_empty() {
            true => "none".into(),
            false => parts
                .iter()
                .map(|l| l.as_str())
                .collect::<Vec<_>>()
                .join(" … "),
        }
    }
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

    async fn write(&mut self, message: &impl Serialize) -> Result<(), PortError> {
        let mut line = serde_json::to_string(message).expect("requests always serialize");
        line.push('\n');
        let written = self.stdin.write_all(line.as_bytes()).await;
        written.map_err(|e| PortError::Unavailable(format!("sidecar: {e}")))
    }

    /// `piece` sees an answer's text as it comes, before the outcome.
    async fn ask(
        &mut self,
        id: u64,
        request: &impl Serialize,
        piece: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<Outcome, PortError> {
        let broken = |e: String| PortError::Unavailable(format!("sidecar: {e}"));
        self.write(request).await?;
        // A reply to an earlier request (one whose caller stopped waiting) is skipped, never taken for this one.
        loop {
            let reply = self
                .stdout
                .next_line()
                .await
                .map_err(|e| broken(e.to_string()))?
                .ok_or_else(|| broken("exited".into()))?;
            // A stray line (a library printing to stdout) isn't the reply: the real one still comes, within `limit`.
            let response: Response = match serde_json::from_str(&reply) {
                Ok(response) => response,
                Err(e) => {
                    log::warn!("Claude: skipped a line that isn't a reply: {e}");
                    continue;
                }
            };
            if response.id == id {
                match response.outcome {
                    Outcome::Chunk(text) => piece(&text),
                    outcome => return Ok(outcome),
                }
                continue;
            }
            // The rest of an answer cancelled with Esc.
            if matches!(response.outcome, Outcome::Chunk(_)) {
                continue;
            }
            if response.id > id {
                return Err(PortError::Failed("reply to another request".into()));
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

/// Esc in the bar: the sidecar stops request `id`, whose caller no longer waits for it.
pub async fn cancel(slot: &Slot, id: u64) {
    if let Some(sidecar) = slot.lock().await.as_mut()
        && let Err(e) = sidecar.write(&super::protocol::Cancel { cancel: id }).await
    {
        log::warn!("Claude: a cancelled phrase may run on: {e}");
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
    piece: &(dyn Fn(&str) + Send + Sync),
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
    let result = match timeout(limit, sidecar.ask(id, request, piece)).await {
        Ok(result) => result,
        Err(_) => Err(PortError::Unavailable("Claude took too long".into())),
    };
    let unavailable = match &result {
        Ok(outcome) => outcome.is_unavailable(),
        Err(e) => matches!(e, PortError::Unavailable(_)),
    };
    // One line per failure, with the cause and never the phrase (RNF-11; `logging` redacts it again).
    let failure = match &result {
        Ok(outcome) => outcome.failure().map(str::to_string),
        Err(e) => Some(e.to_string()),
    };
    if let Some(cause) = failure {
        let exit = match sidecar.child.try_wait() {
            Ok(Some(status)) => status.to_string(),
            _ => "running".into(),
        };
        log::warn!(
            "Claude {}: {cause}; sidecar {exit}; stderr: {}",
            if unavailable { "unavailable" } else { "failed" },
            sidecar.stderr.summary()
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
