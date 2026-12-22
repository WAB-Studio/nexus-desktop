//! Background sync (RF-39): the jobs no one waits on, each retrying by itself. Each runtime reports its tries
//! here and waits here, so the Sync view can show how each job is doing and "Retry now" can wake it. A test run
//! pauses them all (`pause_lock`): what is pending stays as it is and is never sent to the fake servers.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::{Notify, RwLock, RwLockReadGuard, RwLockWriteGuard};

use crate::ports::PortError;

/// How long "Retry now" waits for the try before giving the view back its button.
const RETRY_WAIT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Job {
    /// TimeLog's daily upload (RF-23).
    Timelog,
    /// A recorded meeting's transcript, summary and Nodex note (RF-29 to RF-32).
    Meetings,
    /// Gmail receipts to HomeFund's Inbox (RF-14).
    Gmail,
    /// The daily encrypted copy to the person's Google Drive (RF-66).
    Backup,
    /// What studyAid's server has to do with the student's Claude and no one asking (RF-34).
    Studyaid,
}

/// In the order of `Job`.
pub const JOBS: [Job; 5] = [
    Job::Timelog,
    Job::Meetings,
    Job::Gmail,
    Job::Backup,
    Job::Studyaid,
];

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum JobState {
    Ok,
    /// Not tried yet, or work is still waiting.
    Waiting,
    /// The last try failed; it retries by itself.
    Failing,
    /// The test MCP is on; it goes on when it turns off.
    Paused,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobStatus {
    pub job: Job,
    pub state: JobState,
    /// Items still waiting, such as meetings in processing.
    pub pending: usize,
    /// Unix ms.
    pub last_attempt_ms: Option<u64>,
    pub next_retry_ms: Option<u64>,
    pub error: Option<JobError>,
    /// What the last good try sent, when the job counts it (TimeLog's days).
    pub last_items: Option<usize>,
}

/// Why the last try failed, as `{ code, detail }`: the UI shows the `code`'s text, never the core's own words.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct JobError {
    /// `unavailable` (no network or the app didn't answer), `failed` (the app refused it), `sign_in_required`, or
    /// `unknown` when the runtime gave only a message.
    pub code: &'static str,
    pub detail: String,
}

impl From<&PortError> for JobError {
    fn from(error: &PortError) -> Self {
        let (code, detail) = match error {
            PortError::Unavailable(detail) => ("unavailable", detail),
            PortError::Failed(detail) | PortError::Refused { detail, .. } => ("failed", detail),
            PortError::SignInRequired(detail) => ("sign_in_required", detail),
        };
        Self {
            code,
            detail: detail.clone(),
        }
    }
}

#[derive(Default, Clone)]
struct Attempt {
    at_ms: u64,
    next_ms: Option<u64>,
    error: Option<JobError>,
    items: Option<usize>,
}

#[derive(Default)]
pub struct BackgroundJobs {
    attempts: Mutex<HashMap<Job, Attempt>>,
    wake: [Notify; JOBS.len()],
    /// Told when a try ends, for "Retry now" to wait on it.
    tried: [Notify; JOBS.len()],
    /// Jobs a "Retry now" is waiting on: a second press joins it instead of waking the job again.
    retrying: Mutex<HashSet<Job>>,
    /// Whether sync is paused. Each try holds a read guard (`gate`), so pausing waits for the tries
    /// running: none can be halfway when the apps switch to the fakes.
    paused: RwLock<bool>,
}

impl BackgroundJobs {
    /// A try ended: `error` is why it failed, kept with its kind for the Sync view; `next` is when it runs
    /// again, if it does.
    pub fn attempted_with(&self, job: Job, error: Option<&PortError>, next: Option<Duration>) {
        self.record(job, error.map(JobError::from), None, next);
    }

    /// A good try that sent `items`, for the Sync view to say so.
    pub fn sent(&self, job: Job, items: usize, next: Option<Duration>) {
        self.record(job, None, Some(items), next);
    }

    fn record(
        &self,
        job: Job,
        error: Option<JobError>,
        items: Option<usize>,
        next: Option<Duration>,
    ) {
        // RF-67: every background try's outcome; its detail stays in the Sync view.
        match (&error, items) {
            (Some(e), _) => log::warn!("sync {job:?}: try failed: {}", e.code),
            (None, Some(items)) => log::info!("sync {job:?}: try ok, {items} sent"),
            (None, None) => log::info!("sync {job:?}: try ok"),
        }
        let now = now_ms();
        let attempt = Attempt {
            at_ms: now,
            next_ms: next.map(|wait| now + wait.as_millis() as u64),
            error,
            items,
        };
        self.attempts.lock().unwrap().insert(job, attempt);
        self.tried[job as usize].notify_waiters();
    }

    /// Sleeps `wait`, or less if "Retry now" is pressed.
    pub async fn wait(&self, job: Job, wait: Duration) {
        tokio::select! {
            () = tokio::time::sleep(wait) => {}
            () = self.wake[job as usize].notified() => {}
        }
    }

    /// Taken before each try and held until it ends: `true` means sync is paused.
    pub async fn gate(&self) -> RwLockReadGuard<'_, bool> {
        self.paused.read().await
    }

    /// To pause or resume: given once the tries running have ended, and no try starts while it is held.
    pub async fn pause_lock(&self) -> RwLockWriteGuard<'_, bool> {
        self.paused.write().await
    }

    pub fn retry_now(&self, job: Job) {
        log::info!("sync {job:?}: woken to try now");
        self.wake[job as usize].notify_waiters();
    }

    /// "Retry now" from the Sync view: wakes the job and waits for its try to end, up to `RETRY_WAIT`. `false`
    /// if it didn't end by then, such as when the job is paused.
    pub async fn retry_and_wait(&self, job: Job) -> bool {
        let tried = self.tried[job as usize].notified();
        tokio::pin!(tried);
        tried.as_mut().enable();
        if self.retrying.lock().unwrap().insert(job) {
            self.retry_now(job);
        }
        let ended = tokio::time::timeout(RETRY_WAIT, tried).await.is_ok();
        self.retrying.lock().unwrap().remove(&job);
        ended
    }

    pub fn status(&self, job: Job, pending: usize) -> JobStatus {
        let attempt = self.attempts.lock().unwrap().get(&job).cloned();
        let paused = !matches!(self.paused.try_read().as_deref(), Ok(&false));
        let state = match &attempt {
            _ if paused => JobState::Paused,
            Some(Attempt { error: Some(_), .. }) => JobState::Failing,
            Some(_) if pending == 0 => JobState::Ok,
            _ => JobState::Waiting,
        };
        JobStatus {
            job,
            state,
            pending,
            last_attempt_ms: attempt.as_ref().map(|a| a.at_ms),
            // Paused there is no next try, and one already due is the try running now.
            next_retry_ms: attempt
                .as_ref()
                .and_then(|a| a.next_ms)
                .filter(|&next| !paused && next > now_ms()),
            last_items: attempt.as_ref().and_then(|a| a.items),
            error: attempt.and_then(|a| a.error),
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}
