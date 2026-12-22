//! studyAid's server for the flow tests: a fake of `app/shared/flow.ts`, whose test says what happens next, and a script
//! in place of the sidecar (tests/fixtures/studyaid-runner.mjs).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use nexus_lib::adapters::claude::runner::Runner;
use nexus_lib::adapters::studyaid::Backend;
use nexus_lib::modules::studyaid::flows::{FlowInfo, Flows};
use serde_json::{Value, json};
use tokio::sync::{Notify, mpsc};
use tokio::time::{sleep, timeout};
use uuid::Uuid;

use crate::studyaid_backend::studyaid;
use crate::studyaid_proxy::draw;

/// What happens to a flow, for the test to say what the server says then: `{ event, data }`, `{ task }`, and at its end
/// `{ done }`, `{ failed: { status, message } }` or `{ cut }`.
pub enum Happens<'a> {
    Start(&'a str, &'a Value),
    /// A task's result: its id, its outcome.
    Result(&'a str, &'a Value),
    Stop,
}

pub type Script = Box<dyn Fn(Happens) -> Vec<Value> + Send + Sync>;

#[derive(Default)]
pub struct Mailbox {
    said: Vec<Value>,
    end: Option<Value>,
    results: Vec<Value>,
}

pub struct Server {
    script: Script,
    pub flows: Mutex<BTreeMap<String, Mailbox>>,
    /// Every request but the ones that ask for more.
    pub asked: Mutex<Vec<String>>,
    /// Answers to lose, by how the request ends (`/results`): it is done, and its answer never arrives.
    pub lost: Mutex<Vec<&'static str>>,
    pub offered: Mutex<Value>,
    news: Notify,
}

impl Server {
    pub fn take(&self, id: &str, said: Vec<Value>) {
        let mut flows = self.flows.lock().unwrap();
        let flow = flows.entry(id.into()).or_default();
        for said in said {
            let end = ["done", "failed", "cut"]
                .iter()
                .any(|end| said.get(end).is_some());
            match end {
                true => flow.end = Some(said),
                false => flow.said.push(said),
            }
        }
        self.news.notify_waiters();
    }

    fn reply(&self, id: &str, after: usize) -> Option<Response> {
        let flows = self.flows.lock().unwrap();
        let cut = || {
            (
                StatusCode::GONE,
                Json(json!({ "error": "It was cut", "code": "flow_cut" })),
            )
        };
        let Some(flow) = flows.get(id) else {
            return Some(cut().into_response());
        };
        if flow.said.len() <= after && flow.end.is_none() {
            return None;
        }
        let new = || flow.said.iter().enumerate().skip(after);
        let mut events = Vec::new();
        let mut tasks = Vec::new();
        for (at, said) in new() {
            let mut said = said.clone();
            said["seq"] = json!(at + 1);
            match said.get("task") {
                Some(task) if flow.results.contains(&task["id"]) => {}
                Some(_) => tasks.push(said),
                None => events.push(said),
            }
        }
        let mut reply =
            json!({ "flowId": id, "events": events, "tasks": tasks, "state": "running" });
        if let Some(end) = &flow.end {
            if end.get("cut").is_some() {
                return Some(cut().into_response());
            }
            reply["sessions"] = json!({ "forget": ["old"] });
            reply["state"] = if end.get("done").is_some() {
                "done"
            } else {
                "failed"
            }
            .into();
            reply["value"] = end["done"].clone();
            reply["error"] = end["failed"].clone();
        }
        Some(Json(reply).into_response())
    }

    async fn held(&self, id: &str, after: usize) -> Response {
        loop {
            let news = self.news.notified();
            if let Some(reply) = self.reply(id, after) {
                return reply;
            }
            // As the real one does past its hold, sooner.
            if timeout(Duration::from_secs(1), news).await.is_err() {
                let nothing =
                    json!({ "flowId": id, "events": [], "tasks": [], "state": "running" });
                return Json(nothing).into_response();
            }
        }
    }

    fn answer(&self, path: &str, answer: Response) -> Response {
        let mut lost = self.lost.lock().unwrap();
        match lost.iter().position(|end| path.ends_with(end)) {
            Some(at) => {
                lost.remove(at);
                StatusCode::BAD_GATEWAY.into_response()
            }
            None => answer,
        }
    }

    fn note(&self, what: String) {
        self.asked.lock().unwrap().push(what);
    }

    pub fn asked(&self, what: &str) -> usize {
        let asked = self.asked.lock().unwrap();
        asked.iter().filter(|asked| asked.starts_with(what)).count()
    }
}

type At = State<Arc<Server>>;

fn routes(server: Arc<Server>) -> Router {
    let start = async |State(server): At, Json(body): Json<Value>| {
        let key = body["key"].as_str().unwrap();
        let name = body["flow"].as_str().unwrap();
        server.note(format!("start {name} {}", body["args"]));
        assert!(Uuid::parse_str(body["driver"].as_str().unwrap()).is_ok());
        if !server.flows.lock().unwrap().contains_key(key) {
            let said = (server.script)(Happens::Start(name, &body["args"]));
            if let Some(refused) = said.first().and_then(|said| said.get("refused")) {
                let status = refused["status"].as_u64().unwrap() as u16;
                let error = Json(json!({ "error": refused["message"] }));
                return (StatusCode::from_u16(status).unwrap(), error).into_response();
            }
            server.take(key, said);
        }
        let answer = server.held(key, 0).await;
        server.answer("/flows", answer)
    };
    let more = async |State(server): At,
                      Path(id): Path<String>,
                      Query(query): Query<BTreeMap<String, usize>>| {
        server.held(&id, query["after"]).await
    };
    let result = async |State(server): At, Path(id): Path<String>, Json(body): Json<Value>| {
        let task = &body["taskId"];
        server.note(format!("result {}", task.as_str().unwrap()));
        let first = {
            let mut flows = server.flows.lock().unwrap();
            let results = &mut flows.get_mut(&id).unwrap().results;
            let first = !results.contains(task);
            results.push(task.clone());
            first
        };
        if first {
            let outcome = &body["result"];
            let said = (server.script)(Happens::Result(task.as_str().unwrap(), outcome));
            server.take(&id, said);
        }
        let after = body["after"].as_u64().unwrap() as usize;
        let nothing = json!({ "flowId": id, "events": [], "tasks": [], "state": "running" });
        let answer = server.reply(&id, after);
        server.answer(
            "/results",
            answer.unwrap_or_else(|| Json(nothing).into_response()),
        )
    };
    let cancel = async |State(server): At, Path(id): Path<String>| {
        server.note("cancel".into());
        let said = (server.script)(Happens::Stop);
        server.take(&id, said);
        let nothing = json!({ "flowId": id, "events": [], "tasks": [], "state": "running" });
        (server.reply(&id, 100)).unwrap_or_else(|| Json(nothing).into_response())
    };
    let work = async |State(server): At| Json(server.offered.lock().unwrap().clone());
    Router::new()
        .route("/api/flows", post(start))
        .route("/api/flows/{id}", get(more))
        .route("/api/flows/{id}/results", post(result))
        .route("/api/flows/{id}/cancel", post(cancel))
        .route("/api/agent-work", get(work))
        .route("/mcp", post(async || StatusCode::SERVICE_UNAVAILABLE))
        .with_state(server)
}

pub struct Set {
    pub server: Arc<Server>,
    pub backend: Arc<Backend>,
    pub flows: Arc<Flows>,
    /// The names of the flows that run, each time they change.
    pub changed: mpsc::UnboundedReceiver<Vec<String>>,
    pub log: PathBuf,
}

pub async fn set(script: impl Fn(Happens) -> Vec<Value> + Send + Sync + 'static) -> Set {
    let server = Arc::new(Server {
        script: Box::new(script),
        flows: Mutex::default(),
        asked: Mutex::default(),
        lost: Mutex::default(),
        offered: Mutex::new(json!({ "items": [], "pausedUntil": null })),
        news: Notify::new(),
    });
    let (backend, _) = studyaid(routes(server.clone())).await;
    let cwd = std::env::temp_dir().join(format!("nexus-test-{}", Uuid::new_v4()));
    let script = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/studyaid-runner.mjs"
    );
    let reachable = Arc::new(AtomicBool::new(true));
    let runner = Runner::new("node".into(), script.into(), cwd.clone(), reachable);
    let (tell, changed) = mpsc::unbounded_channel();
    let changed_to = move |running: Vec<FlowInfo>| {
        let _ = tell.send(running.into_iter().map(|flow| flow.flow).collect());
    };
    let changed_to = Box::new(changed_to);
    let flows = Flows::new(backend.clone(), Arc::new(runner), draw(), changed_to);
    Set {
        server,
        backend,
        flows: Arc::new(flows),
        changed,
        log: cwd.join("asked.log"),
    }
}

impl Set {
    /// Until the script was asked that.
    pub async fn logged(&self, what: &str) -> String {
        for _ in 0..200 {
            let log = std::fs::read_to_string(&self.log).unwrap_or_default();
            if log.lines().any(|line| line.starts_with(what)) {
                return log;
            }
            sleep(Duration::from_millis(50)).await;
        }
        panic!("never asked: {what}")
    }
}

pub fn task(id: &str, does: &str) -> Value {
    json!({ "task": {
        "id": id,
        "message": { "text": does },
        "session": { "kind": "new", "stored": false },
        "limits": { "timeoutMs": 60_000 },
    } })
}

pub type Page = mpsc::UnboundedReceiver<Value>;

pub async fn next(page: &mut Page) -> Value {
    let said = timeout(Duration::from_secs(10), page.recv()).await;
    said.expect("the page waits for it")
        .expect("before the end")
}

/// What a page hears to the end, without the times.
pub async fn all(page: &mut Page) -> Vec<Value> {
    let mut all = Vec::new();
    loop {
        let mut said = next(page).await;
        let event = said["kind"] == "event";
        if let Some(at) = said.as_object_mut().unwrap().shift_remove("atMs") {
            assert!(at.as_u64().unwrap() > 1_700_000_000_000);
        }
        all.push(said);
        if !event {
            assert_eq!(page.recv().await, None, "nothing after its end");
            return all;
        }
    }
}
