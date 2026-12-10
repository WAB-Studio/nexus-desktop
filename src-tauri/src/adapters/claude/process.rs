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
    #[cfg(windows)]
    job: Option<super::job::Job>,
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
        #[cfg(windows)]
        let job = super::job::Job::around(&child);
        #[cfg(windows)]
        if job.is_none() {
            log::warn!(
                "Claude: the sidecar runs without a job object; a kill may leave Claude Code behind"
            );
        }
        let stderr = Stderr::default();
        stderr.follow(child.stderr.take().expect("piped stderr"));
        Ok(Self {
            stdin: child.stdin.take().expect("piped stdin"),
            stdout: BufReader::new(child.stdout.take().expect("piped stdout")).lines(),
            stderr,
            child,
            last_used: Instant::now(),
            last_used_at: SystemTime::now(),
            #[cfg(windows)]
            job,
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
                return Ok(response.outcome);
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

    /// Closing stdin lets the sidecar close its Claude Code processes and exit; killing it outright
    /// would leave them behind, so the job then kills the rest of the tree.
    async fn stop(self) {
        let Self {
            mut child,
            stdin,
            #[cfg(windows)]
            job,
            ..
        } = self;
        drop(stdin);
        if timeout(STOP_GRACE, child.wait()).await.is_err() {
            let _ = child.kill().await;
        }
        #[cfg(windows)]
        drop(job);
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

#[cfg(all(test, windows))]
mod tests {
    use std::path::Path;
    use std::process::Command as StdCommand;
    use std::time::Duration;

    use super::Sidecar;

    fn alive(pid: &str) -> bool {
        let list = StdCommand::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH"])
            .output()
            .expect("tasklist runs");
        String::from_utf8_lossy(&list.stdout).contains(pid)
    }

    /// A sidecar that ignores stdin closing and has a child outside Node's own job (Node kills only the
    /// children it spawned itself, not theirs): stopping it must not leave that child behind (RNF-02).
    #[test]
    fn stopping_the_sidecar_kills_its_children() {
        let script = std::env::temp_dir().join("nexus-sidecar-tree.cjs");
        std::fs::write(
            &script,
            r#"const child = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1e6)"], { stdio: "ignore", detached: true });
console.log(child.pid);
setInterval(() => {}, 1e6);"#,
        )
        .unwrap();
        let pid = tauri::async_runtime::block_on(async {
            let mut sidecar = Sidecar::start(Path::new("node"), &script).unwrap();
            let pid = sidecar
                .stdout
                .next_line()
                .await
                .unwrap()
                .unwrap()
                .trim()
                .to_string();
            sidecar.stop().await;
            pid
        });
        let gone = (0..20).any(|_| {
            std::thread::sleep(Duration::from_millis(250));
            !alive(&pid)
        });
        let _ = StdCommand::new("taskkill")
            .args(["/F", "/PID", &pid])
            .output();
        assert!(gone, "the sidecar's child {pid} outlived it");
    }
}
