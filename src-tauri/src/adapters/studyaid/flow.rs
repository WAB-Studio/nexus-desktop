//! One flow as the server keeps it (`app/shared/flow.ts`): its start, what it says next, its tasks' results and its end.
//! What did not arrive is asked for again, while the server can still have the flow.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::{Instant, sleep};
use uuid::Uuid;

use super::{ApiRequest, Backend, StudyAidError, Verb, refusal};

/// The server's `ALIVE_MS`.
const ALIVE: Duration = Duration::from_secs(30);
/// The server's `LEASE_MS`: silent for longer, it has cut the flow. One in the background outlasts a short sleep.
const LEASE: Duration = Duration::from_secs(90);
const BACKGROUND_LEASE: Duration = Duration::from_secs(10 * 60);
/// A start that may not have arrived is sent again this many times: the same key is the same flow.
const START_AGAIN: u32 = 2;
/// More than the server holds a question with nothing to say (`HOLD_MS`).
const HELD: Duration = Duration::from_secs(40);
/// A start may carry documents.
const UPLOAD: Duration = Duration::from_secs(3 * 60);
const FIRST_RETRY: Duration = Duration::from_secs(1);
const MAX_RETRY: Duration = Duration::from_secs(10);

/// `FlowReply`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub flow_id: String,
    pub events: Vec<Told>,
    pub tasks: Vec<Given>,
    pub state: State,
    #[serde(default)]
    pub value: Value,
    pub error: Option<Refusal>,
    pub sessions: Option<Sessions>,
}

#[derive(Deserialize)]
pub struct Told {
    pub seq: u64,
    pub event: String,
    #[serde(default)]
    pub data: Value,
}

#[derive(Deserialize)]
pub struct Given {
    pub seq: u64,
    pub task: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Running,
    Done,
    Failed,
}

#[derive(Deserialize)]
pub struct Refusal {
    pub status: u16,
    pub message: String,
}

#[derive(Deserialize)]
pub struct Sessions {
    pub forget: Vec<String>,
}

/// What a request about a flow was for.
#[derive(Clone, Copy, PartialEq)]
pub enum Asked {
    Start,
    /// What it says next, held by the server while there is nothing.
    More,
    Result,
    Stop,
}

pub type Answer = (Asked, Result<Reply, StudyAidError>);

/// The way to the server of one flow. It is its own driver there: whatever becomes of it, no other flow keeps it alive.
pub struct Line {
    backend: Arc<Backend>,
    id: Uuid,
    /// The server's, once it took it.
    flow_id: OnceLock<String>,
    /// The last `seq` heard.
    after: AtomicU64,
    /// When the server last answered.
    answered: Mutex<Instant>,
    lease: Duration,
}

impl Line {
    /// `queues`: nobody waits for it.
    pub fn new(backend: Arc<Backend>, id: Uuid, queues: bool) -> Self {
        Self {
            backend,
            id,
            flow_id: OnceLock::new(),
            after: AtomicU64::new(0),
            answered: Mutex::new(Instant::now()),
            lease: if queues { BACKGROUND_LEASE } else { LEASE },
        }
    }

    async fn once(&self, request: &ApiRequest) -> Result<Vec<u8>, StudyAidError> {
        let fill = |ours: reqwest::RequestBuilder| match &request.body {
            Some(body) => ours.timeout(UPLOAD).json(body),
            None => ours.timeout(HELD),
        };
        let method = request.method.into();
        let answer = self.backend.whole(method, &request.path, fill).await?;
        *self.answered.lock().unwrap() = Instant::now();
        match answer.status {
            200..=299 => Ok(answer.body),
            status => Err(in_its_words(status, &answer.body)),
        }
    }

    pub async fn start(self: Arc<Self>, flow: String, args: Value) -> Answer {
        (Asked::Start, self.take(&flow, args).await)
    }

    async fn take(&self, flow: &str, args: Value) -> Result<Reply, StudyAidError> {
        let body = json!({ "flow": flow, "args": args, "key": self.id, "driver": self.id });
        let request = post("/api/flows".into(), body);
        let mut tries = 0;
        loop {
            match self.once(&request).await {
                Err(StudyAidError::Unreachable | StudyAidError::Restarting)
                    if tries < START_AGAIN =>
                {
                    tries += 1;
                    sleep(FIRST_RETRY * tries).await;
                }
                answer => {
                    let reply = read(answer?)?;
                    let _ = self.flow_id.set(reply.flow_id.clone());
                    return Ok(reply);
                }
            }
        }
    }

    /// Asks until the server answers, or can no longer have the flow.
    async fn ask(&self, request: ApiRequest) -> Result<Reply, StudyAidError> {
        let mut wait = FIRST_RETRY;
        loop {
            let error = match self.once(&request).await.and_then(read) {
                Ok(reply) => return Ok(reply),
                Err(e) => e,
            };
            let passes = match &error {
                StudyAidError::Refused { status, .. } => *status >= 500,
                StudyAidError::Unreachable | StudyAidError::Restarting | StudyAidError::Failed => {
                    true
                }
                _ => false,
            };
            if !passes || self.answered.lock().unwrap().elapsed() > self.lease {
                return Err(error);
            }
            sleep(wait).await;
            wait = (wait * 2).min(MAX_RETRY);
        }
    }

    fn path(&self, rest: &str) -> String {
        let id = self.flow_id.get().map_or("", String::as_str);
        format!("/api/flows/{id}{rest}")
    }

    pub fn after(&self) -> u64 {
        self.after.load(Ordering::Relaxed)
    }

    /// All up to `seq` was taken in.
    pub fn heard(&self, seq: u64) {
        self.after.store(seq, Ordering::Relaxed);
    }

    pub async fn more(self: Arc<Self>) -> Answer {
        let request = ApiRequest::get(self.path(&format!("?after={}", self.after())));
        (Asked::More, self.ask(request).await)
    }

    pub async fn cancel(self: Arc<Self>) -> Answer {
        let request = post(self.path("/cancel"), json!({ "after": self.after() }));
        (Asked::Stop, self.ask(request).await)
    }

    /// Again until the server has it, which counts it once.
    pub async fn result(self: Arc<Self>, task: String, result: Value) -> Answer {
        let body = json!({ "after": self.after(), "taskId": task, "result": result });
        let request = post(self.path("/results"), body);
        (Asked::Result, self.ask(request).await)
    }

    /// Never ends: the server hears of the flow also while an answer is on its way.
    pub async fn alive(self: Arc<Self>) {
        loop {
            sleep(ALIVE).await;
            let _ = (self.once(&post(format!("/api/drivers/{}/alive", self.id), json!({})))).await;
        }
    }
}

fn post(path: String, body: Value) -> ApiRequest {
    ApiRequest {
        method: Verb::Post,
        path,
        body: Some(body),
    }
}

fn read(body: Vec<u8>) -> Result<Reply, StudyAidError> {
    serde_json::from_slice(&body).map_err(|_| StudyAidError::Failed)
}

/// `refusal`, keeping what the server says of its own failures: a flow that could not start says why with a 503.
fn in_its_words(status: u16, body: &[u8]) -> StudyAidError {
    let said = || {
        serde_json::from_slice::<Value>(body).ok()?["error"]
            .as_str()
            .map(String::from)
    };
    match (refusal(status, body), said()) {
        (StudyAidError::Restarting | StudyAidError::Failed, Some(message)) => {
            StudyAidError::Refused { status, message }
        }
        (error, _) => error,
    }
}
