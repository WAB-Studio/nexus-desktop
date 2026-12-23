//! The local address the sidecar's studyAid tasks call: the server's tools (`/mcp`) and SDK sessions
//! (`/api/sdk-sessions/…`), passed on by `Backend::open` byte by byte, and the pictures `modules::studyaid::draw` makes
//! (`/draw/blocks`, `/draw/logos`). Its key is its own, new at each start; Claude never holds the student's token.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path, Request, State};
use axum::http::{HeaderMap, HeaderName, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use futures_util::future::BoxFuture;
use tokio::net::TcpListener;

use super::{Address, Backend, StudyAidError};
use crate::adapters::bearer;
use crate::modules::studyaid::draw::{Drawing, Kind};

/// studyAid's `TASK_HEADER` (`app/shared/protocol.ts`): the task a call belongs to, which is all it may touch.
const TASK_HEADER: &str = "x-studyaid-task";
/// The server's own for a session, its largest.
const BODY_LIMIT: usize = 32 * 1024 * 1024;

/// Makes the picture of what an agent wrote: a PNG.
pub type Draw =
    Box<dyn Fn(Drawing) -> BoxFuture<'static, Result<Vec<u8>, StudyAidError>> + Send + Sync>;

/// What each task gets as `run.base` and `run.key`.
pub struct Proxy {
    /// `http://127.0.0.1:<port>`.
    pub base: String,
    pub key: String,
    backend: Arc<Backend>,
    draw: Draw,
    /// Why the last call of a task to its tools did not work, by the task: Claude Code only tells that it failed.
    failures: Mutex<HashMap<String, String>>,
}

impl Proxy {
    /// Serves it for as long as Nexus runs.
    pub async fn serve(backend: Arc<Backend>, draw: Draw) -> std::io::Result<Arc<Self>> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let proxy = Arc::new(Self {
            base: format!("http://{}", listener.local_addr()?),
            key: bearer::new_key().map_err(std::io::Error::other)?,
            backend,
            draw,
            failures: Mutex::default(),
        });
        let router = Router::new()
            .route("/mcp", any(tools))
            .route("/api/sdk-sessions/{id}", get(session).post(session))
            .route("/draw/{what}", post(picture))
            .layer(DefaultBodyLimit::max(BODY_LIMIT))
            .layer(middleware::from_fn_with_state(proxy.clone(), guard))
            .with_state(proxy.clone());
        tauri::async_runtime::spawn(async move {
            if let Err(e) = axum::serve(listener, router).await {
                log::warn!("studyAid: the agents' way to the server ended: {e}");
            }
        });
        Ok(proxy)
    }

    /// Why a task's tools last failed, once: `None` when they answered.
    pub fn failure(&self, task: &str) -> Option<String> {
        self.failures.lock().unwrap().remove(task)
    }

    async fn pass(
        &self,
        method: Method,
        address: Result<Address, StudyAidError>,
        headers: &HeaderMap,
        body: Bytes,
    ) -> Result<Response, StudyAidError> {
        let headers = passing(headers, |name| {
            [header::ACCEPT, header::CONTENT_TYPE].contains(name)
                || ["last-event-id", TASK_HEADER].contains(&name.as_str())
        });
        // No limit of time: a tool may say nothing for minutes, and Claude Code has a limit of its own.
        let fill =
            |request: reqwest::RequestBuilder| request.headers(headers.clone()).body(body.clone());
        let answer = self.backend.open(method, &address?, fill).await?;
        let status = answer.status();
        let headers = passing(answer.headers(), |name| {
            [header::CONTENT_TYPE, header::CACHE_CONTROL].contains(name)
        });
        // Never gathered. Whichever side ends its connection ends the other's.
        let body = Body::from_stream(answer.bytes_stream());
        Ok((status, headers, body).into_response())
    }
}

/// The headers `also` takes, and MCP's own.
fn passing(headers: &HeaderMap, also: impl Fn(&HeaderName) -> bool) -> HeaderMap {
    let all = headers.iter();
    all.filter(|(name, _)| name.as_str().starts_with("mcp-") || also(name))
        .map(|(name, value)| (name.clone(), value.clone()))
        .collect()
}

/// Only the sidecar, which got the key, and never through a name that some page made point here.
async fn guard(State(proxy): State<Arc<Proxy>>, request: Request, next: Next) -> Response {
    let headers = request.headers();
    let host = headers.get(header::HOST).and_then(|h| h.to_str().ok());
    if host != proxy.base.strip_prefix("http://") {
        return StatusCode::FORBIDDEN.into_response();
    }
    match bearer::check(headers, |key| bearer::same(key, &proxy.key)) {
        Ok(()) => next.run(request).await,
        Err(status) => status.into_response(),
    }
}

async fn tools(
    State(proxy): State<Arc<Proxy>>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let answer = proxy.pass(method, proxy.backend.mcp(), &headers, body);
    let answer = answer.await;
    let why = match &answer {
        // The server has no stream of its own to offer: nothing is wrong.
        Ok(answer) if answer.status() == StatusCode::METHOD_NOT_ALLOWED => None,
        Ok(answer) if answer.status().is_success() => None,
        Ok(answer) => Some(format!("HTTP {}", answer.status().as_u16())),
        Err(e) => Some(e.code().to_string()),
    };
    if let Some(task) = headers.get(TASK_HEADER).and_then(|t| t.to_str().ok()) {
        let mut failures = proxy.failures.lock().unwrap();
        match why {
            Some(why) => failures.insert(task.into(), why),
            None => failures.remove(task),
        };
    }
    answer.unwrap_or_else(refused)
}

async fn session(
    State(proxy): State<Arc<Proxy>>,
    method: Method,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    // The SDK's own ids; anything else would be a way to another address.
    if !id
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    let address = proxy.backend.api(&format!("/api/sdk-sessions/{id}"));
    let answer = proxy.pass(method, address, &headers, body).await;
    answer.unwrap_or_else(refused)
}

async fn picture(
    State(proxy): State<Arc<Proxy>>,
    Path(what): Path<String>,
    body: Bytes,
) -> Response {
    let kind = match what.as_str() {
        "blocks" => Kind::Blocks,
        "logos" => Kind::Logos,
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let Ok(input) = serde_json::from_slice(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    match (proxy.draw)(Drawing { kind, input }).await {
        Ok(png) => ([(header::CONTENT_TYPE, "image/png")], png).into_response(),
        // The agent goes on without it.
        Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

/// There was no answer of the server's to pass on.
fn refused(error: StudyAidError) -> Response {
    let status = match error {
        StudyAidError::SignInRequired => StatusCode::UNAUTHORIZED,
        _ => StatusCode::BAD_GATEWAY,
    };
    (status, error.code()).into_response()
}
