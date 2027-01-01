//! Counts the student's active time and brings it to the server. It counts from one report to the next, never past
//! `IDLE` after the last one nor while the PC sleeps; what the server doesn't have is in the store.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::json;
use tokio::sync::{Mutex as Turn, Notify, mpsc};
use tokio::time::sleep;

use super::time::ActiveTime;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError, Verb};
use crate::adapters::studyaid_store::KeptTime;
use crate::ports::PortError;

const IDLE: Duration = Duration::from_secs(3 * 60);
/// Between two looks at the clocks while it counts, and what says that the PC slept in between.
const LOOK: Duration = Duration::from_secs(5);
const SLEPT: Duration = Duration::from_secs(20);
const SEND: Duration = Duration::from_secs(30);
/// What is counted of a stay before its seconds say that the student is there now.
const LIVE: Duration = Duration::from_secs(1);
/// The server's `MAX_HEARTBEAT_SECONDS`.
const MAX_SECONDS: u64 = 120;
/// How far the PC's clock may be from where it should be before the page is told again.
const CLOCK_MOVED_MS: u64 = 1_000;

/// Both clocks: the one that never goes back, which counts, and the PC's, which the page shows with.
#[derive(Debug, Clone, Copy)]
pub struct Moment {
    pub at: Instant,
    pub wall_ms: u64,
}

impl Moment {
    pub fn now() -> Self {
        let wall = SystemTime::now().duration_since(UNIX_EPOCH);
        Self {
            at: Instant::now(),
            wall_ms: wall.map_or(0, |d| d.as_millis() as u64),
        }
    }
}

pub struct Times {
    store: Arc<SqlCipherStore>,
    backend: Arc<Backend>,
    account: Box<dyn Fn() -> Option<String> + Send + Sync>,
    clock: Box<dyn Fn() -> Moment + Send + Sync>,
    tell: mpsc::UnboundedSender<ActiveTime>,
    state: Mutex<State>,
    /// One request at a time.
    turn: Turn<()>,
    wake: Notify,
}

#[derive(Default)]
struct State {
    account: Option<String>,
    /// By exercise.
    kept: BTreeMap<String, KeptTime>,
    /// One at most, however many parts of the window say so.
    counting: Option<Counting>,
}

struct Counting {
    exercise: String,
    /// What is kept from before it is not of now.
    from: Instant,
    /// The last report, the last look, and up to when it is counted.
    reported: Instant,
    looked: Instant,
    until: Instant,
    /// When the page was told it started, on both clocks.
    told: Moment,
}

impl State {
    fn is_live(&self, exercise: &str) -> bool {
        (self.counting.as_ref()).is_some_and(|c| {
            c.exercise == exercise && c.until.saturating_duration_since(c.from) >= LIVE
        })
    }
}

impl Times {
    pub fn new(
        store: Arc<SqlCipherStore>,
        backend: Arc<Backend>,
        account: impl Fn() -> Option<String> + Send + Sync + 'static,
        clock: impl Fn() -> Moment + Send + Sync + 'static,
        tell: mpsc::UnboundedSender<ActiveTime>,
    ) -> Self {
        Self {
            store,
            backend,
            account: Box::new(account),
            clock: Box::new(clock),
            tell,
            state: Mutex::default(),
            turn: Turn::default(),
            wake: Notify::new(),
        }
    }

    /// For as long as Nexus runs. At rest it does nothing.
    pub async fn run(self: Arc<Self>) {
        let mut sent: Option<Instant> = None;
        loop {
            if !self.look() {
                self.wake.notified().await;
                continue;
            }
            if sent.is_none_or(|at| at.elapsed() >= SEND) {
                sent = Some(Instant::now());
                let times = self.clone();
                tauri::async_runtime::spawn(async move { times.send_all().await });
            }
            sleep(LOOK).await;
        }
    }

    /// The student is at the exercise. `recorded`: what the page knows the server has, which may count what is here.
    pub fn active(&self, exercise: &str, recorded: u64) -> Result<(), StudyAidError> {
        let mut state = self.now()?;
        let now = (self.clock)();
        self.count(&mut state, now);
        let time = state.kept.entry(exercise.into()).or_default();
        if recorded > time.recorded + time.millis / 1000 {
            time.recorded = recorded;
        }
        match &mut state.counting {
            Some(counting) if counting.exercise == exercise => counting.reported = now.at,
            _ => {
                self.stop(&mut state);
                state.counting = Some(Counting {
                    exercise: exercise.into(),
                    from: now.at,
                    reported: now.at,
                    looked: now.at,
                    until: now.at,
                    told: now,
                });
                self.told(&mut state, exercise, now);
            }
        }
        drop(state);
        self.wake.notify_one();
        Ok(())
    }

    /// `None`: from whatever exercise it was at.
    pub fn away(&self, exercise: Option<&str>) {
        let mut state = self.state();
        self.count(&mut state, (self.clock)());
        let at = |counting: &Counting| exercise.is_none_or(|id| counting.exercise == id);
        if state.counting.as_ref().is_some_and(at) {
            self.stop(&mut state);
        }
    }

    /// The student deleted their data: none of it is kept nor sent.
    pub fn forget(&self, account: &str) -> Result<(), PortError> {
        let mut state = self.state();
        *state = State::default();
        self.store.forget_work(account)
    }

    /// Sends what an exercise has. What the server will never take is no reason to wait.
    pub async fn flush(&self, exercise: &str) -> Result<(), StudyAidError> {
        let _turn = self.turn.lock().await;
        {
            let mut state = self.state();
            self.count(&mut state, (self.clock)());
        }
        while self.send(exercise).await? {}
        Ok(())
    }

    /// Whether there is anything to do now: it counts, or something is not sent.
    pub fn look(&self) -> bool {
        let Ok(mut state) = self.now() else {
            return false;
        };
        let now = (self.clock)();
        self.count(&mut state, now);
        let told = state
            .counting
            .as_ref()
            .map(|c| (c.exercise.clone(), c.told));
        if let Some((exercise, told)) = told {
            let should = told.wall_ms + (now.at - told.at).as_millis() as u64;
            if should.abs_diff(now.wall_ms) > CLOCK_MOVED_MS {
                self.told(&mut state, &exercise, now);
            }
        }
        state.counting.is_some() || state.kept.values().any(|time| time.millis >= 1000)
    }

    /// Stops at the first that does not get there.
    pub async fn send_all(&self) {
        let Ok(_turn) = self.turn.try_lock() else {
            return;
        };
        let all: Vec<_> = {
            let mut state = self.state();
            self.count(&mut state, (self.clock)());
            state.kept.keys().cloned().collect()
        };
        for exercise in all {
            loop {
                match self.send(&exercise).await {
                    Ok(true) => {}
                    Ok(false) => break,
                    Err(e) => return log::info!("studyAid: active time waits: {e}"),
                }
            }
        }
    }

    pub fn back(&self) {
        self.wake.notify_one();
    }

    /// One request's seconds; `false` once there are none. With the turn.
    async fn send(&self, exercise: &str) -> Result<bool, StudyAidError> {
        let (account, mut time) = {
            let state = self.now()?;
            let time = state.kept.get(exercise).copied().unwrap_or_default();
            (state.account.clone().unwrap_or_default(), time)
        };
        let path = format!("/api/exercises/{exercise}");
        if time.sending > 0 {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Detail {
                active_seconds: u64,
            }
            // What was counted since may wait long.
            self.keep(&account, exercise, time);
            // Its answer was lost: the server's total says whether it was counted.
            let detail = self.backend.read::<Detail>(&path).await;
            match detail {
                Ok(Detail { active_seconds }) => {
                    let counted = active_seconds >= time.recorded + time.sending;
                    let taken = if counted { time.sending } else { 0 };
                    time = self.settle(&account, exercise, taken, Some(active_seconds))?;
                }
                Err(e @ StudyAidError::Refused { .. }) => {
                    return self.dropped(&account, exercise, e);
                }
                Err(e) => return Err(e),
            }
        }
        let seconds = (time.millis / 1000).min(MAX_SECONDS);
        if seconds == 0 {
            return Ok(false);
        }
        let mut body = json!({ "seconds": seconds });
        {
            let mut state = self.now()?;
            // The last of them are of this stay. Only these show the student as studying to others, if they chose so.
            if time.millis / 1000 <= MAX_SECONDS && state.is_live(exercise) {
                body["now"] = true.into();
            }
            if let Some(time) = state.kept.get_mut(exercise) {
                time.sending = seconds;
                self.keep(&account, exercise, *time);
            }
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Recorded {
            active_seconds: u64,
        }
        let request = ApiRequest {
            method: Verb::Post,
            path: format!("{path}/activity"),
            body: Some(body),
        };
        let answer = self.backend.send(&request).await;
        match answer.and_then(|reply| reply.accepted()?.json::<Recorded>()) {
            Ok(Recorded { active_seconds }) => {
                self.settle(&account, exercise, seconds, Some(active_seconds))?;
                Ok(true)
            }
            Err(e @ StudyAidError::Refused { .. }) => self.dropped(&account, exercise, e),
            Err(e) => {
                use StudyAidError::{NotAllowed, NotJoined, SignInRequired, UpdateRequired};
                if let NotAllowed | NotJoined | SignInRequired | UpdateRequired = e {
                    // Turned away before it could count.
                    self.settle(&account, exercise, 0, None)?;
                }
                Err(e)
            }
        }
    }

    /// The seconds being sent have an answer: `taken` of them are on the server, which has `recorded`.
    fn settle(
        &self,
        account: &str,
        exercise: &str,
        taken: u64,
        recorded: Option<u64>,
    ) -> Result<KeptTime, StudyAidError> {
        let mut state = self.state();
        if state.account.as_deref() != Some(account) {
            return Err(StudyAidError::SignInRequired);
        }
        let now = (self.clock)();
        self.count(&mut state, now);
        let time = state.kept.entry(exercise.into()).or_default();
        let expected = time.recorded + taken;
        time.sending = 0;
        time.millis = time.millis.saturating_sub(taken * 1000);
        time.recorded = recorded.unwrap_or(time.recorded);
        let time = *time;
        self.keep(account, exercise, time);
        if recorded.is_some() && time.recorded != expected {
            self.told(&mut state, exercise, now);
        }
        Ok(time)
    }

    /// The exercise is closed or gone: the server will never count them, and the page shows what it has.
    fn dropped(
        &self,
        account: &str,
        exercise: &str,
        why: StudyAidError,
    ) -> Result<bool, StudyAidError> {
        let mut state = self.state();
        if state.account.as_deref() != Some(account) {
            return Err(StudyAidError::SignInRequired);
        }
        let now = (self.clock)();
        self.count(&mut state, now);
        let time = state.kept.entry(exercise.into()).or_default();
        log::warn!(
            "studyAid: {} s of active time not taken: {why}",
            time.millis / 1000
        );
        (time.millis, time.sending) = (0, 0);
        self.keep(account, exercise, *time);
        self.told(&mut state, exercise, now);
        Ok(false)
    }

    /// Up to now, or to where the student stopped being there.
    fn count(&self, state: &mut State, now: Moment) {
        let Some(counting) = &mut state.counting else {
            return;
        };
        let idle = counting.reported + IDLE;
        let slept = now.at.saturating_duration_since(counting.looked) > SLEPT;
        let end = if slept { counting.looked } else { now.at }.min(idle);
        let time = state.kept.entry(counting.exercise.clone()).or_default();
        time.millis += end.saturating_duration_since(counting.until).as_millis() as u64;
        counting.until = end.max(counting.until);
        counting.looked = now.at;
        if slept || now.at >= idle {
            self.stop(state);
        }
    }

    fn stop(&self, state: &mut State) {
        let Some(Counting { exercise, .. }) = state.counting.take() else {
            return;
        };
        let time = state.kept.get(&exercise).copied().unwrap_or_default();
        self.keep(
            state.account.as_deref().unwrap_or_default(),
            &exercise,
            time,
        );
        self.told(state, &exercise, (self.clock)());
    }

    fn told(&self, state: &mut State, exercise: &str, now: Moment) {
        let time = state.kept.get(exercise).copied().unwrap_or_default();
        let counting = state.counting.as_mut().filter(|c| c.exercise == exercise);
        let since = counting.map(|counting| {
            counting.told = now;
            // The part of a second that `seconds` leaves out.
            now.wall_ms.saturating_sub(time.millis % 1000)
        });
        let _ = self.tell.send(ActiveTime {
            exercise_id: exercise.into(),
            seconds: time.recorded + time.millis / 1000,
            since,
        });
    }

    fn keep(&self, account: &str, exercise: &str, time: KeptTime) {
        if let Err(e) = self.store.keep_time(account, exercise, time) {
            log::error!("studyAid: active time not kept in the store: {e}");
        }
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The state of the account whose server this is; `SignInRequired` while there is none.
    fn now(&self) -> Result<MutexGuard<'_, State>, StudyAidError> {
        let account = (self.account)().ok_or(StudyAidError::SignInRequired)?;
        let mut state = self.state();
        if state.account.as_ref() != Some(&account) {
            self.stop(&mut state);
            let kept = self.store.kept_time(&account);
            state.kept = kept.map_err(|e| {
                log::error!("studyAid: active time not read from the store: {e}");
                StudyAidError::Failed
            })?;
            state.account = Some(account);
        }
        Ok(state)
    }
}
