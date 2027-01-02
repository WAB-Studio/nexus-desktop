//! Pending agent work (`app/shared/agent-work.ts`): what the server has to do with no one asking. Each item runs as the
//! flow `agent-work`, whose start claims it. One of the background jobs of the Sync view (RF-39), which holds their
//! gate only while it asks: a flow may take half an hour, and a test run stops it anyway, as its server is another.

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;

use chrono::{DateTime, Days, Local, NaiveTime, Utc};
use serde::Deserialize;
use serde_json::Value;
use tauri::{App, AppHandle, Manager, Runtime};
use tokio::sync::{Notify, watch};
use tokio::time::Instant;

use super::flows::{AGENT_WORK, Flows, IN_BACKGROUND};
use super::runtime;
use crate::adapters::studyaid::{Backend, StudyAidError};
use crate::core::background::{BackgroundJobs, Job};

const PATH: &str = "/api/agent-work";
/// Without a word from the server: its day may not be this PC's.
const EVERY: Duration = Duration::from_secs(60 * 60);
const RETRY: Duration = Duration::from_secs(5 * 60);
/// An item the server still offers just after it ran here waits this long: one that fails at once must not go round.
const AGAIN: Duration = Duration::from_secs(60);
/// More minutes than the server ever waits for a Claude that could not be asked (signed out, no connection): 30
/// (`LONGEST_HOLD`), and what its clock may be ahead of this one. A longer pause is the plan's limit.
const LONGEST_HOLD: i64 = 35;

#[derive(Default)]
pub struct Work {
    /// There may be more: the link is back, or the server said so.
    wake: Notify,
    /// Offered and not started.
    left: AtomicUsize,
    /// A test run pauses every job; a scenario may want this one.
    tested: AtomicBool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Offered {
    items: Vec<Value>,
    /// ISO 8601: nothing is offered until then, as the student's Claude plan is at its limit or could not be asked.
    paused_until: Option<String>,
}

/// Needs the flows, the backend and the background jobs.
pub fn setup(app: &App) {
    app.manage(Arc::new(Work::default()));
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let work = app.state::<Arc<Work>>().inner().clone();
        let backend = app.state::<Arc<Backend>>().inner().clone();
        let flows = app.state::<Arc<Flows>>().inner().clone();
        let jobs = app.state::<BackgroundJobs>();
        crate::updater::settled(&app).await;
        work.follow(&backend, &flows, &jobs, runtime::watch(&app))
            .await;
    });
}

pub fn wake(app: &AppHandle) {
    if let Some(work) = app.try_state::<Arc<Work>>() {
        work.wake();
    }
}

/// What the server has to do, whether it runs here now or waits.
pub fn pending<R: Runtime>(app: &AppHandle<R>) -> usize {
    let running = app
        .try_state::<Arc<Flows>>()
        .map_or(0, |flows| ours(&flows));
    let left = app.try_state::<Arc<Work>>();
    left.map_or(0, |work| work.left.load(Ordering::Relaxed)) + running
}

fn ours(flows: &Flows) -> usize {
    let all = flows.under_way();
    all.iter().filter(|flow| flow.flow == AGENT_WORK).count()
}

impl Work {
    pub fn wake(&self) {
        self.wake.notify_one();
    }

    pub fn test(&self, on: bool) {
        self.tested.store(on, Ordering::Relaxed);
        self.wake();
    }

    /// For as long as Nexus runs. `server`: as in `News::listen`.
    pub async fn follow(
        &self,
        backend: &Backend,
        flows: &Arc<Flows>,
        jobs: &BackgroundJobs,
        mut server: watch::Receiver<Option<String>>,
    ) {
        log::info!("studyAid: pending work loop started");
        let mut started = HashMap::new();
        loop {
            if server.borrow_and_update().is_none() {
                self.left.store(0, Ordering::Relaxed);
                flows.limit.send_replace(None);
                if server.changed().await.is_err() {
                    return;
                }
                continue;
            }
            let gate = jobs.gate().await;
            let wait = if *gate && !self.tested.load(Ordering::Relaxed) {
                EVERY
            } else {
                let looked = tokio::select! {
                    // First: nothing starts for a server that has just gone.
                    biased;
                    changed = server.changed() => match changed {
                        Ok(()) => continue,
                        Err(_) => return,
                    },
                    looked = self.look(backend, flows, &mut started) => looked,
                };
                match looked {
                    Ok(wait) => {
                        jobs.attempted_with(Job::Studyaid, None, Some(wait));
                        wait
                    }
                    Err(e) => {
                        jobs.attempted_with(Job::Studyaid, Some(&e.into()), Some(RETRY));
                        RETRY
                    }
                }
            };
            drop(gate);
            tokio::select! {
                () = jobs.wait(Job::Studyaid, wait) => {}
                () = self.wake.notified() => {}
                () = flows.ended.notified() => {}
                changed = server.changed() => if changed.is_err() {
                    return;
                },
            }
        }
    }

    /// Starts what there is room for, and answers when to look again if nothing happens before.
    async fn look(
        &self,
        backend: &Backend,
        flows: &Arc<Flows>,
        started: &mut HashMap<String, Instant>,
    ) -> Result<Duration, StudyAidError> {
        let before = *flows.limit.borrow();
        let Offered {
            items,
            paused_until,
        } = backend.read(PATH).await?;
        let paused_until = paused_until.and_then(|at| DateTime::parse_from_rfc3339(&at).ok());
        let paused_until = paused_until.map(|at| at.to_utc());
        flows.limit.send_if_modified(|limit| {
            let now = match paused_until {
                Some(at) if (at - Utc::now()).num_minutes() > LONGEST_HOLD => Some(at),
                // It does not say which: what a task said stands.
                Some(_) => *limit,
                // Said by a task while this was asked: the server may not have known.
                None if *limit != before => *limit,
                None => None,
            };
            std::mem::replace(limit, now) != now
        });
        started.retain(|_, at| at.elapsed() < AGAIN);
        let waited = |item: &Value| item["waited"] == true;
        let (first, rest): (Vec<_>, Vec<_>) = items.into_iter().partition(waited);
        let (mut left, mut again) = (0, false);
        for item in first.into_iter().chain(rest) {
            let id = item["id"].as_str().unwrap_or_default();
            let waited = waited(&item);
            if started.contains_key(id) {
                again = true;
                left += 1;
            } else if waited || ours(flows) < IN_BACKGROUND {
                started.insert(id.into(), Instant::now());
                flows.work(item, waited);
            } else {
                left += 1;
            }
        }
        self.left.store(left, Ordering::Relaxed);
        if again {
            return Ok(AGAIN);
        }
        let next = paused_until.unwrap_or_else(|| next_day(Local::now()));
        // A minute more, so that a clock a little ahead of the server's is not told the same again.
        let next = (next - Utc::now()).to_std().unwrap_or_default() + Duration::from_secs(60);
        Ok(if paused_until.is_some() {
            next
        } else {
            next.min(EVERY)
        })
    }
}

fn next_day(now: DateTime<Local>) -> DateTime<Utc> {
    let day = now.date_naive() + Days::new(1);
    let midnight = day.and_time(NaiveTime::MIN).and_local_timezone(Local);
    // None where the clocks change at midnight.
    midnight
        .earliest()
        .map_or(now.to_utc() + Days::new(1), |day| day.to_utc())
}
