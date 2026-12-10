//! RF-45: a studyAid session becomes exactly one study block in TimeLog, whatever is retried; and the reminder comes
//! after the chosen days, once. studyAid and TimeLog are fakes.

mod common;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use async_trait::async_trait;
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use nexus_lib::core::command::Command;
use nexus_lib::core::notices::Notices;
use nexus_lib::core::outbox::Outbox;
use nexus_lib::core::settings::StudySettings;
use nexus_lib::modules::studyaid::reminder::{self, Moment};
use nexus_lib::modules::studyaid::sessions;
use nexus_lib::modules::timelog::event::{Activity, ActivityEvent, StudySession};
use nexus_lib::ports::activity::ActivityStore;
use nexus_lib::ports::{ModuleConnector, Notification, Notifier, PortError};
use serde_json::{Value, json};
use tauri::Url;
use tauri::async_runtime::block_on;
use uuid::Uuid;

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

/// TimeLog's MCP: `log_block` applies each command id once; `down` makes it not answer.
#[derive(Default)]
struct FakeTimeLog {
    down: AtomicBool,
    blocks: Mutex<Vec<(Uuid, Value)>>,
}

#[async_trait]
impl ModuleConnector for FakeTimeLog {
    fn module(&self) -> &'static str {
        "timelog"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        if self.down.load(Ordering::SeqCst) {
            return Err(PortError::Unavailable("TimeLog is down".into()));
        }
        assert_eq!(command.action, "log_block");
        let mut blocks = self.blocks.lock().unwrap();
        if !blocks.iter().any(|(id, _)| *id == command.id) {
            blocks.push((command.id, command.payload.clone()));
        }
        Ok(json!({ "ok": true }))
    }

    async fn query(&self, tool: &str, _: Value) -> Result<Value, PortError> {
        assert_eq!(tool, "list_projects");
        Ok(json!([{ "id": "p-calc", "name": "cálculo 1" }, { "id": "p-x", "name": "Other" }]))
    }
}

#[test]
fn a_session_becomes_one_timelog_block_and_a_retry_never_duplicates_it() {
    let store = common::temp_store();
    let timelog = Arc::new(FakeTimeLog::default());
    let outbox = Outbox::new(store.clone());
    outbox.connect(timelog.clone());
    let now = SystemTime::now();
    let start = now - DAY;
    let session = |seconds: u64, finished: bool| {
        json!([{
            "id": "calc/1@start",
            "course": "Cálculo 1",
            "start": iso(start),
            "end": iso(start + Duration::from_secs(seconds + 60)),
            "seconds": seconds,
            "finished": finished,
        }])
    };
    // Nexus's window was in front for 20 of its minutes: TimeLog relabels them instead of adding them.
    store
        .save(&ActivityEvent {
            id: Uuid::new_v4(),
            start,
            end: start + Duration::from_secs(1200),
            activity: Activity::Window {
                app: "nexus.exe".into(),
                title: "Nexus".into(),
                url: None,
            },
        })
        .unwrap();
    let served = Arc::new(Mutex::new(session(600, false)));
    let http = reqwest::Client::new();

    block_on(async {
        let web = fake_studyaid(served.clone()).await;
        let read = || sessions::read(&http, &web, KEY, store.as_ref(), now);
        assert_eq!(read().await.unwrap(), 1);
        assert_eq!(
            sessions::send(&outbox, store.as_ref()).await.unwrap(),
            0,
            "still growing: not sent"
        );

        *served.lock().unwrap() = session(1800, true);
        assert_eq!(read().await.unwrap(), 1);
        timelog.down.store(true, Ordering::SeqCst);
        assert!(
            sessions::send(&outbox, store.as_ref()).await.is_err(),
            "TimeLog down: it waits"
        );
        timelog.down.store(false, Ordering::SeqCst);
        assert_eq!(sessions::send(&outbox, store.as_ref()).await.unwrap(), 1);

        // A retry, a restart reading the same sessions again: nothing more reaches TimeLog.
        assert_eq!(read().await.unwrap(), 0);
        assert_eq!(sessions::send(&outbox, store.as_ref()).await.unwrap(), 0);
    });

    let blocks = timelog.blocks.lock().unwrap();
    assert_eq!(blocks.len(), 1);
    let (id, block) = &blocks[0];
    assert_eq!(
        *id,
        sessions::command(&study("calc/1@start"), None, Duration::ZERO).id
    );
    assert_eq!(
        *block,
        json!({
            "kind": "study",
            "title": "Cálculo 1",
            "start": DateTime::<Utc>::from(start).format("%Y-%m-%dT%H:%M:%SZ").to_string(),
            "durationSeconds": 1800,
            "trackedSeconds": 1200,
            "projectId": "p-calc",
        }),
        "course and time only"
    );
}

fn study(id: &str) -> StudySession {
    StudySession {
        id: id.into(),
        course: String::new(),
        start: SystemTime::UNIX_EPOCH,
        end: SystemTime::UNIX_EPOCH,
        seconds: 1,
        finished: true,
    }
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
        finished: true,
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
