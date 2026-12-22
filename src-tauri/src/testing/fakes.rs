//! Fake HomeFund, Nodex, WordBook, TimeLog, Deepgram and Google Drive (RNF-07): in test mode every app points here, so
//! nothing reaches Wilson's data. The apps' MCPs (`apps`) take the real tools' inputs and answer like them, with the rows
//! in `fixtures.json`; Nodex also keeps the notes it wrote and its trash doors (`nodex`). studyAid's is no fake but the way
//! to its server on fixtures (`studyaid`). Everything received is kept for `read_state`.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, LazyLock, Mutex};

use axum::Router;
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, RawQuery, Request, State};
use axum::http::StatusCode;
use axum::http::header::{AUTHORIZATION, CACHE_CONTROL, HOST, WWW_AUTHENTICATE};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, post};
use rmcp::model::CallToolResult;
use rmcp::transport::streamable_http_server::{
    StreamableHttpService, session::local::LocalSessionManager,
};
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::adapters::mcp::FAKE_TOKEN;
use apps::FakeApp;

mod apps;
mod contracts;
pub mod drive;
mod live;
mod nodex;
pub mod studyaid;

pub(crate) static FIXTURES: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("fixtures.json")).expect("invalid testing/fixtures.json")
});

/// Every fake, MCP apps and plain HTTP services alike.
pub fn names() -> impl Iterator<Item = &'static str> {
    let apps = FIXTURES.as_object().expect("fixtures are an object").keys();
    apps.map(String::as_str)
        .chain(["deepgram", "drive", "studyaid"])
}

/// What the fakes received and how the scenario wants them to behave; the fake Drive (RF-66) lives in memory.
#[derive(Default)]
pub struct Fakes(Mutex<FakeState>, pub Arc<drive::FakeDrive>);

#[derive(Default)]
struct FakeState {
    received: BTreeMap<String, Vec<Value>>,
    down: BTreeSet<String>,
    inbox: bool,
    /// Inbox deliveries accepted or rejected: they leave `list_inbox`, as in HomeFund.
    decided: BTreeSet<String>,
    /// (app, command id) → the tool and the answer it got, as the apps' `mcp_commands` keep it.
    commands: BTreeMap<(String, String), (String, CallToolResult)>,
    /// The notes the fake Nodex wrote, live or in its trash.
    notes: nodex::Notes,
    studyaid: studyaid::StudyAid,
}

impl Fakes {
    /// `down` answer 503 like an app that doesn't respond; `inbox` fills HomeFund's Inbox. Nodex's trash is emptied
    /// back into its notes.
    pub fn set(&self, down: &[&str], inbox: bool) {
        let mut state = self.0.lock().unwrap();
        state.down = down.iter().map(|s| s.to_string()).collect();
        state.inbox = inbox;
        nodex::all_live(&mut state.notes);
        self.1.set_down(down.contains(&"drive"));
    }

    pub fn received(&self) -> BTreeMap<String, Vec<Value>> {
        self.0.lock().unwrap().received.clone()
    }

    pub fn clear(&self) {
        let mut state = self.0.lock().unwrap();
        state.received.clear();
        state.decided.clear();
        state.commands.clear();
        state.notes.clear();
    }

    fn record(&self, fake: &str, call: Value) {
        let mut state = self.0.lock().unwrap();
        state.received.entry(fake.into()).or_default().push(call);
    }
}

/// Serves every fake on a random local port and returns its base URL; each app lives at `<base>/<app>`.
pub async fn serve(
    fakes: Arc<Fakes>,
) -> std::io::Result<(String, tauri::async_runtime::JoinHandle<()>)> {
    let mut router = Router::new();
    for app in FIXTURES.as_object().unwrap().keys() {
        let fakes = fakes.clone();
        let app: &'static str = app;
        let service = StreamableHttpService::new(
            move || {
                Ok(FakeApp {
                    app,
                    fakes: fakes.clone(),
                })
            },
            LocalSessionManager::default().into(),
            Default::default(),
        );
        let mcp = Router::new()
            .route_service(&format!("/{app}/mcp"), service)
            .layer(middleware::from_fn(signed_in));
        router = router.merge(mcp);
    }
    let router = router
        .route("/timelog/api/ingest", post(ingest))
        .route("/nodex/api/notas/{id}/papelera", post(nodex::trash))
        .route("/nodex/api/notas/{id}/restaurar", post(nodex::restore))
        // Recordings over ~1 min pass axum's 2 MB default body limit.
        .route(
            "/deepgram/v1/listen",
            post(listen).layer(DefaultBodyLimit::disable()),
        )
        .route("/studyaid/{*path}", any(studyaid::pass))
        .with_state(fakes.clone())
        .layer(middleware::from_fn_with_state(fakes.clone(), down));
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let base = format!("http://{}", listener.local_addr()?);
    // Deepgram's live websocket is answered before axum sees the connection.
    let listener = live::Listener::new(listener, fakes)?;
    let task = tauri::async_runtime::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            log::warn!("test fakes stopped: {e}");
        }
    });
    Ok((base, task))
}

/// A fake the scenario took down answers like a server that is there but failing (an app's MCP like shelf's
/// `unavailable()`, when Supabase Auth doesn't answer), and studyAid's like one that is off.
async fn down(State(fakes): State<Arc<Fakes>>, request: Request, next: Next) -> Response {
    let fake = request.uri().path().split('/').nth(1).unwrap_or_default();
    if fakes.0.lock().unwrap().down.contains(fake) {
        if fake == "studyaid" {
            return studyaid::off();
        }
        if FIXTURES.get(fake).is_none() {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        }
        let body = axum::Json(json!({ "error": "unavailable" }));
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            [(CACHE_CONTROL, "no-store")],
            body,
        )
            .into_response();
    }
    next.run(request).await
}

/// Every app's MCP takes only a bearer it knows (here the fakes' token) and refuses anything else like
/// mcp-handler's `withMcpAuth`: a 401 whose challenge names the app's protected-resource metadata.
async fn signed_in(request: Request, next: Next) -> Response {
    let bearer = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|h| h.to_str().ok());
    if bearer == Some(format!("Bearer {FAKE_TOKEN}").as_str()) {
        return next.run(request).await;
    }
    let app = request.uri().path().split('/').nth(1).unwrap_or_default();
    let host = request
        .headers()
        .get(HOST)
        .and_then(|h| h.to_str().ok())
        .unwrap_or_default();
    let metadata = FIXTURES[app]["resourceMetadataPath"]
        .as_str()
        .unwrap_or_default();
    let description = "No authorization provided";
    let challenge = format!(
        r#"Bearer error="invalid_token", error_description="{description}", resource_metadata="http://{host}{metadata}""#
    );
    let body = axum::Json(json!({ "error": "invalid_token", "error_description": description }));
    (
        StatusCode::UNAUTHORIZED,
        [(WWW_AUTHENTICATE, challenge)],
        body,
    )
        .into_response()
}

/// TimeLog's upload: TimeLog replaces each day it gets and answers `{ written, days }`.
async fn ingest(State(fakes): State<Arc<Fakes>>, body: axum::Json<Value>) -> axum::Json<Value> {
    let days = body.0["days"].clone();
    let count = days.as_array().map_or(0, Vec::len);
    fakes.record("timelog", json!({ "upload": body.0, "atMs": now_ms() }));
    axum::Json(json!({ "written": count, "days": days }))
}

/// The fake Deepgram's first line: only a test recording says it, so it finds an old one left behind (RNF-07).
pub const FAKE_OPENING: &str = "Good morning. Let's go over the Acme launch.";

/// Deepgram's pre-recorded transcription. A meeting sends two requests, one per channel (the app's, diarized, and
/// the microphone's), so each is recorded with its channel. Together they are a short planning call with a decision,
/// action items and an open question at different moments (R3-04), so the summary's sections, who is who and the
/// time chips can be tested; all inside the first 35 s, as long as a test recording.
async fn listen(
    State(fakes): State<Arc<Fakes>>,
    RawQuery(query): RawQuery,
    body: Bytes,
) -> axum::Json<Value> {
    let diarized = query.is_some_and(|q| q.contains("diarize_model="));
    let channel = if diarized { "app" } else { "mic" };
    fakes.record(
        "deepgram",
        json!({ "channel": channel, "audioBytes": body.len(), "atMs": now_ms() }),
    );
    let said: &[(f64, f64, u32, &str)] = if diarized {
        &[
            (0.5, 4.0, 0, FAKE_OPENING),
            (
                8.0,
                12.0,
                1,
                "The landing page is ready, so I think we can launch on Friday.",
            ),
            (
                16.0,
                19.5,
                0,
                "Agreed: we launch on Friday. Maria sends the press release by Thursday.",
            ),
            (
                26.0,
                30.0,
                1,
                "One open question: do we have budget for paid ads this month?",
            ),
        ]
    } else {
        &[
            (
                4.5,
                7.5,
                0,
                "Thanks. I reviewed the copy yesterday and it reads well.",
            ),
            (
                20.0,
                24.0,
                0,
                "I'll update the pricing page before Wednesday.",
            ),
            (
                31.0,
                34.0,
                0,
                "I'll ask finance about the ad budget and tell you tomorrow.",
            ),
        ]
    };
    let transcript = said.iter().map(|s| s.3).collect::<Vec<_>>().join(" ");
    let utterances: Vec<Value> = said
        .iter()
        .map(|&(start, end, speaker, text)| {
            json!({ "start": start, "end": end, "speaker": speaker, "transcript": text })
        })
        .collect();
    axum::Json(json!({
        "results": {
            "channels": [{ "alternatives": [{ "transcript": transcript, "confidence": 0.99, "words": [] }] }],
            "utterances": utterances
        }
    }))
}

pub fn now_ms() -> u64 {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    since.map_or(0, |d| d.as_millis() as u64)
}
