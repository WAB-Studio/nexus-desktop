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

use super::protocol::{Outcome, Response, Step};
use super::stderr::{Stderr, failure_line};
use crate::ports::PortError;

pub(super) const IDLE: Duration = Duration::from_secs(5 * 60);
/// Time for the sidecar to close its waiting Claude Code process before it is killed.
pub(super) const STOP_GRACE: Duration = Duration::from_secs(5);

pub(super) type Output = Lines<BufReader<ChildStdout>>;
pub type Slot = Arc<Mutex<Option<Sidecar>>>;

/// A sidecar's Node and all it starts, which end with it.
pub(super) struct Process {
    child: Child,
    pub(super) stderr: Stderr,
    #[cfg(windows)]
    job: Option<crate::adapters::windows::job::Job>,
}

impl Process {
    pub(super) fn start(
        node: &Path,
        script: &Path,
    ) -> Result<(Self, ChildStdin, Output), PortError> {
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
        let job = child
            .raw_handle()
            .and_then(crate::adapters::windows::job::Job::around);
        #[cfg(windows)]
        if job.is_none() {
            log::warn!(
                "Claude: the sidecar runs without a job object; a kill may leave Claude Code behind"
            );
        }
        let stderr = Stderr::default();
        stderr.follow(child.stderr.take().expect("piped stderr"));
        let stdin = child.stdin.take().expect("piped stdin");
        let stdout = BufReader::new(child.stdout.take().expect("piped stdout")).lines();
        let process = Self {
            child,
            stderr,
            #[cfg(windows)]
            job,
        };
        Ok((process, stdin, stdout))
    }

    pub(super) fn exit(&mut self) -> String {
        match self.child.try_wait() {
            Ok(Some(status)) => status.to_string(),
            _ => "running".into(),
        }
    }

    /// Once its stdin is closed, which lets the sidecar close its Claude Code processes and exit; killing it outright
    /// would leave them behind, so the job then kills the rest of the tree.
    /// Answers how it exited.
    pub(super) async fn end(mut self) -> String {
        let exit = match timeout(STOP_GRACE, self.child.wait()).await {
            Ok(Ok(status)) => status.to_string(),
            _ => {
                // It may have exited just now; `kill_on_drop` ends it with the handle anyway.
                let _ = self.child.kill().await;
                "killed".into()
            }
        };
        #[cfg(windows)]
        drop(self.job.take());
        exit
    }
}

pub struct Sidecar {
    process: Process,
    stdin: ChildStdin,
    stdout: Output,
    last_used: Instant,
    /// The wall clock at `last_used`: after the PC slept, the idle stop may not have run (its timer can stand
    /// still while asleep) and the process holds a connection that died with the network.
    last_used_at: SystemTime,
}

impl Sidecar {
    fn start(node: &Path, script: &Path) -> Result<Self, PortError> {
        let (process, stdin, stdout) = Process::start(node, script)?;
        Ok(Self {
            process,
            stdin,
            stdout,
            last_used: Instant::now(),
            last_used_at: SystemTime::now(),
        })
    }

    async fn write(&mut self, message: &impl Serialize) -> Result<(), PortError> {
        let mut line = serde_json::to_string(message).expect("requests always serialize");
        line.push('\n');
        let written = self.stdin.write_all(line.as_bytes()).await;
        written.map_err(|_| PortError::Unavailable("sidecar_io".into()))
    }

    /// `chunk` sees an answer's text as it comes (the bar's or the copilot's), and `step` each tool Claude calls
    /// (RF-74), before the outcome.
    async fn ask(
        &mut self,
        id: u64,
        request: &impl Serialize,
        chunk: &mut (dyn FnMut(&str) + Send),
        step: &(dyn Fn(&Step) + Sync),
    ) -> Result<Outcome, PortError> {
        let broken = |code: &str| PortError::Unavailable(code.into());
        self.write(request).await?;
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
                match response.outcome {
                    Outcome::Chunk(text) => chunk(&text),
                    Outcome::Step(called) => step(&called),
                    outcome => return Ok(outcome),
                }
                continue;
            }
            // The rest of an answer cancelled with Esc.
            if matches!(response.outcome, Outcome::Chunk(_) | Outcome::Step(_)) {
                continue;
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

    async fn stop(self) {
        drop(self.stdin);
        self.process.end().await;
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
    chunk: &mut (dyn FnMut(&str) + Send),
) -> Result<Outcome, PortError> {
    ask_with_steps(slot, node, script, id, request, limit, chunk, &|_| {}).await
}

/// `ask`, with each tool Claude calls handed to `step` as it happens (RF-74).
// The slot's request and its two streams; grouping them in a struct would only rename them.
#[allow(clippy::too_many_arguments)]
pub async fn ask_with_steps(
    slot: &Slot,
    node: &Path,
    script: &Path,
    id: u64,
    request: &(impl Serialize + Sync),
    limit: Duration,
    chunk: &mut (dyn FnMut(&str) + Send),
    step: &(dyn Fn(&Step) + Sync),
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
    let result = match timeout(limit, sidecar.ask(id, request, chunk, step)).await {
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
        Err(PortError::Refused { code, .. }) => Some(code.to_string()),
    };
    if let Some(cause) = failure {
        let exit = sidecar.process.exit();
        log::warn!(
            "{}",
            failure_line(unavailable, &cause, &exit, &sidecar.process.stderr)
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
        // A test's cleanup: a child already gone makes taskkill fail, which is the point.
        let _ = StdCommand::new("taskkill")
            .args(["/F", "/PID", &pid])
            .output();
        assert!(gone, "the sidecar's child {pid} outlived it");
    }
}
