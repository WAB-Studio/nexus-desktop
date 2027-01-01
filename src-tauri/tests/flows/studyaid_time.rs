//! RF-34: the student's active time is counted once, and only while they are there. The clocks and the server are fakes.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::adapters::studyaid::{Backend, StudyAidError};
use nexus_lib::modules::studyaid::active_time::{Moment, Times};
use nexus_lib::modules::studyaid::time::ActiveTime;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::sync::mpsc;

use crate::common::temp_store;
use crate::studyaid_backend::studyaid;

const START_MS: u64 = 1_800_000_000_000;

#[derive(Clone, Copy, PartialEq)]
enum Way {
    Up,
    Down,
    /// It counts them, and its answer is lost.
    Deaf,
    Closed,
}

struct Server {
    way: Mutex<Way>,
    total: AtomicU64,
    /// The seconds of each request it took.
    took: Mutex<Vec<u64>>,
    /// What each said of `now`.
    now: Mutex<Vec<Value>>,
}

impl Server {
    fn is(&self, way: Way) {
        *self.way.lock().unwrap() = way;
    }

    fn took(&self) -> Vec<u64> {
        std::mem::take(&mut self.took.lock().unwrap())
    }
}

async fn server() -> (Arc<Server>, Arc<Backend>) {
    let server = Arc::new(Server {
        way: Mutex::new(Way::Up),
        total: AtomicU64::new(0),
        took: Mutex::default(),
        now: Mutex::default(),
    });
    let total = |server: &Server| {
        let total = server.total.load(Ordering::SeqCst);
        Json(json!({ "activeSeconds": total })).into_response()
    };
    let here = server.clone();
    let detail = async move || match *here.way.lock().unwrap() {
        Way::Down => StatusCode::BAD_GATEWAY.into_response(),
        _ => total(&here),
    };
    let here = server.clone();
    let activity = async move |Json(body): Json<Value>| -> Response {
        let way = *here.way.lock().unwrap();
        let seconds = body["seconds"].as_u64().unwrap();
        assert!((1..=120).contains(&seconds), "{seconds}");
        match way {
            Way::Down => return StatusCode::BAD_GATEWAY.into_response(),
            Way::Closed => {
                let error = json!({ "error": "Closed" });
                return (StatusCode::CONFLICT, Json(error)).into_response();
            }
            _ => {}
        }
        here.took.lock().unwrap().push(seconds);
        here.now.lock().unwrap().push(body["now"].clone());
        here.total.fetch_add(seconds, Ordering::SeqCst);
        match way {
            Way::Deaf => StatusCode::GATEWAY_TIMEOUT.into_response(),
            _ => total(&here),
        }
    };
    let routes = Router::new()
        .route("/api/exercises/loops", get(detail))
        .route("/api/exercises/loops/activity", post(activity));
    let (backend, _) = studyaid(routes).await;
    (server, backend)
}

/// The two clocks, moved by hand.
#[derive(Clone)]
struct Clocks(Arc<Mutex<Moment>>);

impl Clocks {
    fn new() -> Self {
        Self(Arc::new(Mutex::new(Moment {
            at: Instant::now(),
            wall_ms: START_MS,
        })))
    }

    fn pass(&self, seconds: u64) {
        let mut now = self.0.lock().unwrap();
        now.at += Duration::from_secs(seconds);
        now.wall_ms += seconds * 1000;
    }
}

type Told = mpsc::UnboundedReceiver<ActiveTime>;

fn times(store: &Arc<SqlCipherStore>, backend: &Arc<Backend>, clocks: &Clocks) -> (Times, Told) {
    let (tell, told) = mpsc::unbounded_channel();
    let (clocks, account) = (clocks.0.clone(), || Some("ana".to_string()));
    let clock = move || *clocks.lock().unwrap();
    let times = Times::new(store.clone(), backend.clone(), account, clock, tell);
    (times, told)
}

/// The student is there `seconds` more, using it as they go.
fn stay(times: &Times, clocks: &Clocks, seconds: u64) {
    for _ in 0..seconds {
        clocks.pass(1);
        times.active("loops", 0).unwrap();
    }
}

fn last(told: &mut Told) -> (u64, Option<u64>) {
    let mut last = None;
    while let Ok(time) = told.try_recv() {
        last = Some(time);
    }
    let last = last.expect("nothing told");
    (last.seconds, last.since)
}

#[test]
fn time_counts_once_and_only_while_the_student_is_there() {
    block_on(async {
        let (server, backend) = server().await;
        server.total.store(100, Ordering::SeqCst);
        let clocks = Clocks::new();
        let (times, mut told) = times(&temp_store(), &backend, &clocks);
        times.active("loops", 100).unwrap();
        assert_eq!(last(&mut told), (100, Some(START_MS)));
        // Two parts of the window say so at once.
        for _ in 0..20 {
            clocks.pass(1);
            times.active("loops", 100).unwrap();
            times.active("loops", 100).unwrap();
        }
        assert!(told.try_recv().is_err(), "told only when something changes");
        times.flush("loops").await.unwrap();
        assert_eq!(server.took(), [20]);
        // Three minutes from the last report, and not one more.
        for _ in 0..60 {
            clocks.pass(5);
            times.look();
        }
        assert_eq!(last(&mut told), (100 + 20 + 180, None));
        times.flush("loops").await.unwrap();
        assert_eq!(server.took(), [120, 60]);
        assert!(!times.look(), "nothing to do at rest");

        // Another exercise ends the first; one that is not at hand says nothing of it.
        times.active("loops", 0).unwrap();
        clocks.pass(3);
        times.active("recursion", 0).unwrap();
        times.away(Some("loops"));
        clocks.pass(4);
        times.away(None);
        let all: Vec<_> = std::iter::from_fn(|| told.try_recv().ok()).collect();
        let recursion = all.last().unwrap();
        assert_eq!(recursion.exercise_id, "recursion");
        assert_eq!((recursion.seconds, recursion.since), (4, None));
        times.flush("loops").await.unwrap();
        assert_eq!(server.took(), [3]);
    });
}

#[test]
fn a_sleep_does_not_count_and_a_moved_clock_is_put_right() {
    block_on(async {
        let (server, backend) = server().await;
        let clocks = Clocks::new();
        let (times, mut told) = times(&temp_store(), &backend, &clocks);
        times.active("loops", 0).unwrap();
        stay(&times, &clocks, 10);
        // Asleep an hour; the student is back before the core looks again.
        clocks.pass(3600);
        times.active("loops", 0).unwrap();
        stay(&times, &clocks, 5);
        let now = clocks.0.lock().unwrap().wall_ms;
        assert_eq!(last(&mut told), (10, Some(now - 5000)));
        // A minute asleep, with the last report recent: only up to the sleep.
        clocks.pass(60);
        times.look();
        assert_eq!(last(&mut told), (15, None));

        // Windows puts the clock an hour back: the page counts from the new one.
        times.active("loops", 0).unwrap();
        clocks.pass(5);
        clocks.0.lock().unwrap().wall_ms -= 3_600_000;
        times.look();
        let now = clocks.0.lock().unwrap().wall_ms;
        assert_eq!(last(&mut told), (20, Some(now)));
        times.look();
        assert!(told.try_recv().is_err());
        times.flush("loops").await.unwrap();
        assert_eq!(server.took(), [20]);
    });
}

#[test]
fn time_with_the_link_down_is_kept_and_counted_once() {
    block_on(async {
        let (server, backend) = server().await;
        let (store, clocks) = (temp_store(), Clocks::new());
        let (before, _told) = times(&store, &backend, &clocks);
        server.is(Way::Down);
        before.active("loops", 0).unwrap();
        for _ in 0..10 {
            stay(&before, &clocks, 30);
            before.send_all().await;
        }
        assert_eq!(before.flush("loops").await, Err(StudyAidError::Restarting));
        drop(before);

        // After a restart it goes, in parts the server takes.
        let (after, mut told) = times(&store, &backend, &clocks);
        assert!(after.look());
        server.is(Way::Up);
        after.send_all().await;
        assert_eq!(server.took(), [120, 120, 60]);

        // Counted, and only the answer lost: not sent again.
        server.is(Way::Deaf);
        after.active("loops", 300).unwrap();
        stay(&after, &clocks, 30);
        assert_eq!(after.flush("loops").await, Err(StudyAidError::Restarting));
        server.is(Way::Up);
        stay(&after, &clocks, 10);
        after.flush("loops").await.unwrap();
        assert_eq!(server.took(), [30, 10]);
        assert_eq!(server.total.load(Ordering::SeqCst), 340);

        // Closed on another computer: the page shows what counted, and nothing waits for ever.
        while told.try_recv().is_ok() {}
        server.is(Way::Closed);
        stay(&after, &clocks, 7);
        after.away(Some("loops"));
        assert_eq!(last(&mut told), (347, None));
        after.flush("loops").await.unwrap();
        assert_eq!(last(&mut told), (340, None));
        assert!(!after.look());
        assert_eq!(store.kept_time("ana").unwrap().len(), 0);
    });
}

#[test]
fn only_live_seconds_say_that_the_student_is_there_now() {
    block_on(async {
        let (server, backend) = server().await;
        let (store, clocks) = (temp_store(), Clocks::new());
        let sent = || {
            let now = std::mem::take(&mut *server.now.lock().unwrap());
            server.took().into_iter().zip(now).collect::<Vec<_>>()
        };
        let (before, _told) = times(&store, &backend, &clocks);
        server.is(Way::Down);
        before.active("loops", 0).unwrap();
        stay(&before, &clocks, 130);
        before.send_all().await;
        drop(before);

        // Kept from before a restart, also as the student comes back.
        server.is(Way::Up);
        let (after, _told) = times(&store, &backend, &clocks);
        after.active("loops", 0).unwrap();
        after.send_all().await;
        assert_eq!(sent(), [(120, Value::Null), (10, Value::Null)]);

        stay(&after, &clocks, 30);
        after.send_all().await;
        assert_eq!(sent(), [(30, json!(true))]);

        // The link was down meanwhile: only the last ones are of now.
        server.is(Way::Down);
        stay(&after, &clocks, 150);
        after.send_all().await;
        server.is(Way::Up);
        after.send_all().await;
        assert_eq!(sent(), [(120, Value::Null), (30, json!(true))]);

        // They left before it went.
        stay(&after, &clocks, 10);
        after.away(None);
        after.send_all().await;
        assert_eq!(sent(), [(10, Value::Null)]);
    });
}
