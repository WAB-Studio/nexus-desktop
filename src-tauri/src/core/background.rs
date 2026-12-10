//! Background sync (RF-39): the jobs no one waits on, each retrying by itself. Each runtime reports its tries
//! here and waits here, so the Sync view can show how each job is doing and "Retry now" can wake it.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::Notify;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Job {
    /// TimeLog's daily upload (RF-23).
    Timelog,
    /// A recorded meeting's transcript, summary and Nodex note (RF-29 to RF-32).
    Meetings,
    /// Gmail receipts to HomeFund's Inbox (RF-14).
    Gmail,
}

pub const JOBS: [Job; 3] = [Job::Timelog, Job::Meetings, Job::Gmail];

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum JobState {
    Ok,
    /// Not tried yet, or work is still waiting.
    Waiting,
    /// The last try failed; it retries by itself.
    Failing,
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
    pub error: Option<String>,
}

#[derive(Default, Clone)]
struct Attempt {
    at_ms: u64,
    next_ms: Option<u64>,
    error: Option<String>,
}

#[derive(Default)]
pub struct BackgroundJobs {
    attempts: Mutex<HashMap<Job, Attempt>>,
    wake: [Notify; 3],
}

impl BackgroundJobs {
    /// A try ended: `error` is why it failed; `next` is when it runs again, if it does.
    pub fn attempted(&self, job: Job, error: Option<String>, next: Option<Duration>) {
        let now = now_ms();
        let attempt = Attempt {
            at_ms: now,
            next_ms: next.map(|wait| now + wait.as_millis() as u64),
            error,
        };
        self.attempts.lock().unwrap().insert(job, attempt);
    }

    /// Sleeps `wait`, or less if "Retry now" is pressed.
    pub async fn wait(&self, job: Job, wait: Duration) {
        tokio::select! {
            () = tokio::time::sleep(wait) => {}
            () = self.wake[job as usize].notified() => {}
        }
    }

    pub fn retry_now(&self, job: Job) {
        self.wake[job as usize].notify_waiters();
    }

    pub fn status(&self, job: Job, pending: usize) -> JobStatus {
        let attempt = self.attempts.lock().unwrap().get(&job).cloned();
        let state = match &attempt {
            Some(Attempt { error: Some(_), .. }) => JobState::Failing,
            Some(_) if pending == 0 => JobState::Ok,
            _ => JobState::Waiting,
        };
        JobStatus {
            job,
            state,
            pending,
            last_attempt_ms: attempt.as_ref().map(|a| a.at_ms),
            next_retry_ms: attempt.as_ref().and_then(|a| a.next_ms),
            error: attempt.and_then(|a| a.error),
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}
