//! studyAid's tasks (`sidecar/claude/src/studyaid/lines.ts`): one process of their own runs them all, several at once and
//! told apart by id, so none waits behind another. It starts with the first task and stops after `IDLE` with none.
//! Nothing of a task reaches the log: the sidecar's own lines name its agent, its times and its codes.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::{DateTime, SecondsFormat, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;
use tokio::process::ChildStdin;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::sync::watch;
use tokio::time::{Instant, sleep, timeout};

use super::process::{IDLE, Output, Process, STOP_GRACE};
use crate::ports::PortError;
use crate::testing::{self, FakeClaude};

/// How long past its own limit (`limits.timeoutMs`, which the sidecar keeps) a task may go on.
const BACKSTOP: Duration = Duration::from_secs(2 * 60);
/// The limit of a task that names none: only one that is not valid, which the sidecar refuses at once.
const NO_LIMIT: Duration = Duration::from_secs(60);
/// How long a cancelled task may take to answer: its session is still sent.
const ANSWER: Duration = Duration::from_secs(30);
/// How long Claude Code may take to say who is signed in.
const WHOSE: Duration = Duration::from_secs(15);
/// The server's `ClaudeOf`: nobody is signed in, or it does not say.
pub const NOBODY: &str = "nobody";
const UNKNOWN: &str = "unknown";

/// Where a task calls Nexus back (`adapters::studyaid::proxy`).
#[derive(Debug, Clone, Copy)]
pub struct Callback<'a> {
    pub base: &'a str,
    pub key: &'a str,
}

/// What a task says for the view: an event's name and its data.
pub type Said = (String, Value);

pub struct Runner {
    node: PathBuf,
    script: PathBuf,
    /// The one folder all tasks run in: Claude Code files under it the sessions kept on this PC.
    cwd: PathBuf,
    /// Off in the test MCP's scenarios without Claude.
    reachable: Arc<AtomicBool>,
    /// In a test run: who answers instead of Claude.
    fake: Mutex<Option<FakeClaude>>,
    next_id: AtomicU64,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    live: Option<Live>,
    /// Sessions to delete from this PC when the process starts again.
    forget: Vec<String>,
    last_ended: Option<Instant>,
}

/// The process that runs. Dropping `input` closes its stdin, which ends it.
struct Live {
    input: UnboundedSender<String>,
    waiting: Waiting,
}

/// The tasks it runs, by id; `None` once it is gone.
type Waiting = Arc<Mutex<Option<HashMap<u64, UnboundedSender<Line>>>>>;

#[derive(Deserialize)]
struct Line {
    id: u64,
    session: Option<String>,
    event: Option<String>,
    #[serde(default)]
    data: Value,
    result: Option<Value>,
    whose: Option<String>,
}

/// A task given to the process. Dropped before its result, Claude stops too.
struct Given<'a> {
    runner: &'a Arc<Runner>,
    id: u64,
    input: UnboundedSender<String>,
    waiting: Waiting,
    lines: UnboundedReceiver<Line>,
}

impl Given<'_> {
    fn cancel(&self) {
        let _ = self.input.send(json!({ "cancel": self.id }).to_string());
    }
}

impl Drop for Given<'_> {
    fn drop(&mut self) {
        let unanswered = (self.waiting.lock().unwrap().as_mut())
            .is_some_and(|waiting| waiting.remove(&self.id).is_some());
        if unanswered {
            self.cancel();
        }
        self.runner.ended();
    }
}

impl Runner {
    pub fn new(node: PathBuf, script: PathBuf, cwd: PathBuf, reachable: Arc<AtomicBool>) -> Self {
        Self {
            node,
            script,
            cwd,
            reachable,
            fake: Mutex::default(),
            next_id: AtomicU64::default(),
            state: Mutex::default(),
        }
    }

    pub fn pretend(&self, fake: Option<FakeClaude>) {
        *self.fake.lock().unwrap() = fake;
    }

    /// Whose Claude is on this PC (`ClaudeOf`, `app/shared/work.ts`).
    pub async fn whose(self: &Arc<Self>) -> String {
        if let Some(fake) = *self.fake.lock().unwrap() {
            // With nobody signed in the server starts nothing by itself: a test run asks for what it wants done.
            let works = fake == FakeClaude::AlsoUnasked;
            return if works { UNKNOWN } else { NOBODY }.into();
        }
        let Ok(mut given) = self.give(|id| json!({ "id": id, "whose": true })) else {
            return UNKNOWN.into();
        };
        let said = timeout(WHOSE, given.lines.recv()).await;
        let said = said.ok().flatten().and_then(|line| line.whose);
        said.unwrap_or_else(|| UNKNOWN.into())
    }

    /// Runs a task (`AgentTask`) and answers its `TaskResult`, whatever happens to it. `stop` turning true is the
    /// student's Stop: what the task cost still comes. What it says meanwhile goes to `said`.
    pub async fn run(
        self: &Arc<Self>,
        task: Value,
        back: Callback<'_>,
        mut stop: watch::Receiver<bool>,
        said: &UnboundedSender<Said>,
    ) -> Value {
        let fake = *self.fake.lock().unwrap();
        if let Some(fake) = fake {
            return testing::tasks::run(fake, &task, back, &mut stop, said).await;
        }
        let started = Utc::now();
        let session = Session::of(&task);
        let limit = task["limits"]["timeoutMs"].as_u64();
        let limit = limit.map_or(NO_LIMIT, Duration::from_millis) + BACKSTOP;
        let failed = |message: &str| {
            let outcome = json!({ "kind": "failed", "code": "sdk_error", "message": message });
            result(started, session.left(), outcome)
        };
        let run = json!({ "base": back.base, "key": back.key, "cwd": self.cwd });
        let mut given = match self.give(|id| json!({ "id": id, "task": task, "run": run })) {
            Ok(given) => given,
            Err(e) => {
                log::warn!("studyAid: {e}");
                return failed("the process that runs Claude did not start");
            }
        };
        let mut wrote_in = None;
        // How it ends if it does not say so itself.
        let mut cut: Option<Value> = None;
        let mut late = std::pin::pin!(sleep(limit));
        loop {
            tokio::select! {
                line = given.lines.recv() => match line {
                    Some(Line { result: Some(result), .. }) => return result,
                    Some(Line { session: Some(id), .. }) => wrote_in = Some(id),
                    Some(Line { event: Some(event), data, .. }) => {
                        let _ = said.send((event, data));
                    }
                    Some(_) => {}
                    None => {
                        if session.is_new_there() {
                            // The copy a new session leaves on this PC, which the task deletes at its end.
                            self.forget(wrote_in.take().into_iter().collect());
                        }
                        let mut result = failed("the process that runs Claude ended in the middle of the task");
                        if let Some(id) = wrote_in.filter(|_| session.here) {
                            result["sessionId"] = id.into();
                        }
                        return result;
                    }
                },
                () = stopped(&mut stop), if cut.is_none() => {
                    given.cancel();
                    cut = Some(json!({ "kind": "stopped" }));
                    late.as_mut().reset(Instant::now() + ANSWER);
                }
                () = &mut late => match cut.take() {
                    None => {
                        log::warn!("studyAid: task {} went on past its limit", given.id);
                        given.cancel();
                        cut = Some(json!({ "kind": "agent_limit", "limit": "time" }));
                        late.as_mut().reset(Instant::now() + ANSWER);
                    }
                    Some(outcome) => {
                        log::warn!("studyAid: task {} did not answer its cancel", given.id);
                        self.give_up(&given);
                        return result(started, session.left(), outcome);
                    }
                },
            }
        }
    }

    /// Deletes this PC's copies of sessions no turn continues, now or when the process starts again.
    pub fn forget(&self, sessions: Vec<String>) {
        if sessions.is_empty() {
            return;
        }
        let mut state = self.state.lock().unwrap();
        state.forget.extend(sessions);
        self.tell_forget(&mut state);
    }

    fn tell_forget(&self, state: &mut State) {
        let State { live, forget, .. } = state;
        if let Some(live) = live
            && live.waiting.lock().unwrap().is_some()
            && !forget.is_empty()
        {
            let line = json!({ "forget": std::mem::take(forget), "cwd": self.cwd });
            let _ = live.input.send(line.to_string());
        }
    }

    /// `line`: what the process is asked, with the id its answers come with.
    fn give(self: &Arc<Self>, line: impl FnOnce(u64) -> Value) -> Result<Given<'_>, PortError> {
        if !self.reachable.load(Ordering::Relaxed) {
            return Err(PortError::Unavailable("Claude is unreachable".into()));
        }
        let mut state = self.state.lock().unwrap();
        let (sender, lines) = unbounded_channel();
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let taken = |live: &Live| {
            let mut waiting = live.waiting.lock().unwrap();
            let there = waiting.as_mut();
            there
                .map(|waiting| waiting.insert(id, sender.clone()))
                .is_some()
        };
        if !state.live.as_ref().is_some_and(taken) {
            let live = Live::start(&self.node, &self.script)?;
            taken(&live);
            state.live = Some(live);
            self.tell_forget(&mut state);
        }
        let live = state.live.as_ref().expect("started above");
        // If it just died, whoever reads its lines ends the task.
        let _ = live.input.send(line(id).to_string());
        Ok(Given {
            runner: self,
            id,
            input: live.input.clone(),
            waiting: live.waiting.clone(),
            lines,
        })
    }

    /// A task that answers nothing, not even its cancel: with no other in it, its process goes.
    fn give_up(&self, given: &Given) {
        let mut state = self.state.lock().unwrap();
        let alone = (given.waiting.lock().unwrap().as_ref())
            .is_some_and(|waiting| waiting.keys().all(|id| *id == given.id));
        let same = |live: &Live| Arc::ptr_eq(&live.waiting, &given.waiting);
        if alone && state.live.as_ref().is_some_and(same) {
            state.live = None;
        }
    }

    fn idle(state: &State) -> bool {
        let nobody = |live: &Live| {
            (live.waiting.lock().unwrap().as_ref()).is_none_or(|waiting| waiting.is_empty())
        };
        state.live.as_ref().is_some_and(nobody)
    }

    /// Stops the process once `IDLE` passes with no task.
    fn ended(self: &Arc<Self>) {
        let mut state = self.state.lock().unwrap();
        state.last_ended = Some(Instant::now());
        if !Self::idle(&state) {
            return;
        }
        let runner = Arc::downgrade(self);
        tauri::async_runtime::spawn(async move {
            sleep(IDLE).await;
            let Some(runner) = runner.upgrade() else {
                return;
            };
            let mut state = runner.state.lock().unwrap();
            if Self::idle(&state) && state.last_ended.is_some_and(|at| at.elapsed() >= IDLE) {
                state.live = None;
            }
        });
    }
}

impl Live {
    fn start(node: &Path, script: &Path) -> Result<Self, PortError> {
        let (process, stdin, stdout) = Process::start(node, script)?;
        log::info!("studyAid: Claude's process started");
        let (input, to_write) = unbounded_channel();
        let waiting: Waiting = Arc::new(Mutex::new(Some(HashMap::new())));
        tauri::async_runtime::spawn(tend(process, stdin, to_write, stdout, waiting.clone()));
        Ok(Self { input, waiting })
    }
}

/// The process from its start to its end: what is written to it, whole lines from a task of their own so that no caller
/// who leaves cuts one, and each line it says to the task it is of.
async fn tend(
    process: Process,
    mut stdin: ChildStdin,
    mut to_write: UnboundedReceiver<String>,
    mut stdout: Output,
    waiting: Waiting,
) {
    let mut writer = tauri::async_runtime::spawn(async move {
        while let Some(mut line) = to_write.recv().await {
            line.push('\n');
            if stdin.write_all(line.as_bytes()).await.is_err() {
                break;
            }
        }
    });
    tokio::select! {
        () = hear(&mut stdout, &waiting) => {}
        // Asked to end, or it takes no more: what it still says is heard.
        _ = &mut writer => {
            let _ = timeout(STOP_GRACE, hear(&mut stdout, &waiting)).await;
        }
    }
    writer.abort();
    // With their senders, so each task learns.
    let left = waiting.lock().unwrap().take().map_or(0, |left| left.len());
    let stderr = process.stderr.clone();
    let exit = process.end().await;
    let stderr = stderr.summary();
    log::info!("studyAid: Claude's process ended with {left} tasks: {exit}; stderr: {stderr}");
}

/// Hands each line to its task until there are no more.
async fn hear(stdout: &mut Output, waiting: &Waiting) {
    while let Ok(Some(text)) = stdout.next_line().await {
        // A library printing to stdout.
        let Ok(line) = serde_json::from_str::<Line>(&text) else {
            log::warn!("studyAid: skipped a line of Claude's process that is not one of its own");
            continue;
        };
        let mut waiting = waiting.lock().unwrap();
        let Some(waiting) = waiting.as_mut() else {
            return;
        };
        // None: the rest of a task nobody waits for any more.
        let task = match line.result.is_some() || line.whose.is_some() {
            true => waiting.remove(&line.id),
            false => waiting.get(&line.id).cloned(),
        };
        if let Some(task) = task {
            let _ = task.send(line);
        }
    }
}

/// What the server knows of the session a task writes in.
struct Session {
    /// Kept on this PC only, not on the server.
    here: bool,
    kind: String,
    /// The one it goes on in, not a copy.
    same: Option<String>,
}

impl Session {
    fn of(task: &Value) -> Self {
        let session = &task["session"];
        let same = session["id"].as_str().filter(|_| session["fork"] == false);
        Self {
            here: session["stored"] == false,
            kind: session["kind"].as_str().unwrap_or("none").into(),
            same: same.map(Into::into),
        }
    }

    /// Whether the task makes one on the server.
    fn is_new_there(&self) -> bool {
        !self.here && self.kind == "new"
    }

    /// What there still is when nobody says how the task ended.
    fn left(&self) -> Option<String> {
        self.same.clone()
    }
}

/// The result of a task that gave none, or was never run.
pub fn result(started: DateTime<Utc>, session: Option<String>, outcome: Value) -> Value {
    let ms = (Utc::now() - started).num_milliseconds().max(0);
    json!({
        "startedAt": started.to_rfc3339_opts(SecondsFormat::Millis, true),
        "durationMs": ms,
        "sessionId": session,
        "usage": null,
        "contextTokens": null,
        "compacted": false,
        "outcome": outcome,
    })
}

/// Resolves once `stop` is true, or nobody can turn it any more.
pub async fn stopped(stop: &mut watch::Receiver<bool>) {
    let _ = stop.wait_for(|stop| *stop).await;
}
