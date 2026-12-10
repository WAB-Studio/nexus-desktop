//! RF-45: a studyAid session becomes exactly one study entry in TimeLog's upload, whatever is retried; and the
//! reminder comes after the chosen days, once. studyAid and TimeLog are fakes.

mod common;

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use nexus_lib::core::notices::Notices;
use nexus_lib::core::settings::StudySettings;
use nexus_lib::modules::studyaid::reminder::{self, Moment};
use nexus_lib::modules::studyaid::sessions;
use nexus_lib::modules::timelog::event::StudySession;
use nexus_lib::modules::timelog::rules::Exclusions;
use nexus_lib::modules::timelog::upload;
use nexus_lib::ports::activity::ActivityStore;
use nexus_lib::ports::{Notification, Notifier, PortError};
use serde_json::{Value, json};
use tauri::Url;
use tauri::async_runtime::block_on;

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const DAY: Duration = Duration::from_secs(86_400);

fn iso(at: SystemTime) -> String {
    DateTime::<Utc>::from(at).to_rfc3339()
}

/// studyAid's `GET /api/study-sessions`, answering whatever `sessions` holds, only with its key.
async fn fake_studyaid(sessions: Arc<Mutex<Value>>) -> Url {
    let router = Router::new().route(
        "/api/study-sessions",
        get(move |headers: HeaderMap| async move {
            assert_eq!(headers["x-studyaid-token"], KEY);
            Json(json!({ "sessions": sessions.lock().unwrap().clone() }))
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await });
    Url::parse(&url).unwrap()
}

/// TimeLog's ingest: every body it was sent.
async fn upload_now(
    store: &dyn ActivityStore,
    now: SystemTime,
    sent: &Arc<Mutex<Vec<Value>>>,
) -> usize {
    let send = |body: Value| {
        sent.lock().unwrap().push(body);
        async { Ok::<(), PortError>(()) }
    };
    upload::upload(store, &Exclusions::parse(""), "PC", now, None, send)
        .await
        .unwrap()
}

/// Every study entry TimeLog received for `id`, in order.
fn entries(sent: &Arc<Mutex<Vec<Value>>>, id: &str) -> Vec<Value> {
    sent.lock()
        .unwrap()
        .iter()
        .flat_map(|body| body["days"].as_array().unwrap().clone())
        .flat_map(|day| {
            day["study_sessions"]
                .as_array()
                .cloned()
                .unwrap_or_default()
        })
        .filter(|entry| entry["session"] == id)
        .collect()
}

#[test]
fn a_session_becomes_one_timelog_entry_and_a_retry_never_duplicates_it() {
    let store = common::temp_store();
    let now = SystemTime::now();
    let start = now - 3 * DAY;
    let session = |seconds: u64| {
        json!([{
            "id": "calc/1@start",
            "course": "Cálculo 1",
            "start": iso(start),
            "end": iso(start + Duration::from_secs(seconds + 60)),
            "seconds": seconds,
            "finished": true,
        }])
    };
    let served = Arc::new(Mutex::new(session(1800)));
    let sent = Arc::new(Mutex::new(Vec::new()));
    let http = reqwest::Client::new();

    block_on(async {
        let web = fake_studyaid(served.clone()).await;
        let sync = || sessions::sync(&http, &web, KEY, store.as_ref(), now);
        assert_eq!(sync().await.unwrap(), 1);
        // A retry, or a restart reading the same sessions again.
        assert_eq!(sync().await.unwrap(), 0);
        assert_eq!(upload_now(store.as_ref(), now, &sent).await, 1);
        assert_eq!(sync().await.unwrap(), 0);
        assert_eq!(
            upload_now(store.as_ref(), now, &sent).await,
            0,
            "an unchanged day stays sent"
        );
        let one = entries(&sent, "calc/1@start");
        assert_eq!(one.len(), 1);
        assert_eq!(one[0]["course"], "Cálculo 1");
        assert_eq!(one[0]["seconds"], 1800);
        let keys: Vec<_> = one[0].as_object().unwrap().keys().cloned().collect();
        assert_eq!(
            keys,
            ["session", "course", "first", "last", "seconds"],
            "course and time only"
        );

        // It grew before it ended: its day goes up again with the same entry replaced, never a second one.
        *served.lock().unwrap() = session(2400);
        assert_eq!(sync().await.unwrap(), 1);
        assert_eq!(upload_now(store.as_ref(), now, &sent).await, 1);
    });
    let both = entries(&sent, "calc/1@start");
    assert_eq!(
        both.len(),
        2,
        "sent twice, each time as the day's only entry for it"
    );
    assert_eq!(both[1]["seconds"], 2400);
}

#[derive(Default)]
struct Toasts(Mutex<Vec<Notification>>);

impl Notifier for Toasts {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        self.0.lock().unwrap().push(notification);
        Ok(())
    }
}

#[test]
fn the_reminder_comes_after_the_chosen_days_and_only_once() {
    let store = common::temp_store();
    let toasts = Arc::new(Toasts::default());
    let notices = Notices::new(toasts.clone(), store.clone());
    let settings = StudySettings::default();
    let studied = SystemTime::now() - 10 * DAY;
    let check = |now: SystemTime, recording: bool| {
        let moment = Moment {
            now,
            enabled: true,
            recording,
        };
        reminder::check(store.as_ref(), &notices, &settings, &moment);
        toasts.0.lock().unwrap().len()
    };

    assert_eq!(
        check(studied, false),
        0,
        "no session yet: nothing to measure from"
    );
    let session = StudySession {
        id: "calc/1@a".into(),
        course: "Cálculo 1".into(),
        start: studied - Duration::from_secs(1800),
        end: studied,
        seconds: 1500,
    };
    store.save_study(&[session]).unwrap();

    assert_eq!(check(studied + 2 * DAY, false), 0, "two days: too soon");
    assert_eq!(
        check(studied + 3 * DAY, true),
        0,
        "never during a meeting recording"
    );
    assert_eq!(check(studied + 3 * DAY, false), 1);
    assert_eq!(
        check(studied + 3 * DAY + Duration::from_secs(60), false),
        1,
        "once a day"
    );
    let body = &toasts.0.lock().unwrap()[0].body;
    assert!(body.contains('3'), "{body}");
}
