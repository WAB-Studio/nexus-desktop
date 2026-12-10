//! Fake HomeFund, Nodex, WordBook, TimeLog and Deepgram (RNF-07): in test mode every app points here, so nothing
//! reaches Wilson's data. They answer with the real tool names (`fixtures.json`) and keep what they received,
//! which `read_state` shows.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, LazyLock, Mutex};

use axum::Router;
use axum::body::Bytes;
use axum::extract::{RawQuery, Request, State};
use axum::http::StatusCode;
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, ListToolsResult,
    PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::transport::streamable_http_server::{
    StreamableHttpService, session::local::LocalSessionManager,
};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{Map, Value, json};
use tokio::net::TcpListener;
use uuid::Uuid;

mod live;

static FIXTURES: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("fixtures.json")).expect("invalid testing/fixtures.json")
});

/// Every fake, MCP apps and plain HTTP services alike.
pub fn names() -> impl Iterator<Item = &'static str> {
    let apps = FIXTURES.as_object().expect("fixtures are an object").keys();
    apps.map(String::as_str).chain(["deepgram"])
}

/// What the fakes received and how the scenario wants them to behave.
#[derive(Default)]
pub struct Fakes(Mutex<FakeState>);

#[derive(Default)]
struct FakeState {
    received: BTreeMap<String, Vec<Value>>,
    down: BTreeSet<String>,
    inbox: bool,
}

impl Fakes {
    /// `down` answer 503 like an app that doesn't respond; `inbox` fills HomeFund's Inbox.
    pub fn set(&self, down: &[&str], inbox: bool) {
        let mut state = self.0.lock().unwrap();
        state.down = down.iter().map(|s| s.to_string()).collect();
        state.inbox = inbox;
    }

    pub fn received(&self) -> BTreeMap<String, Vec<Value>> {
        self.0.lock().unwrap().received.clone()
    }

    pub fn clear(&self) {
        self.0.lock().unwrap().received.clear();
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
        router = router.route_service(&format!("/{app}/mcp"), service);
    }
    let router = router
        .route("/timelog/api/ingest", post(ingest))
        .route("/deepgram/v1/listen", post(listen))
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

/// A fake the scenario took down answers like a server that is there but failing.
async fn down(State(fakes): State<Arc<Fakes>>, request: Request, next: Next) -> Response {
    let fake = request.uri().path().split('/').nth(1).unwrap_or_default();
    if fakes.0.lock().unwrap().down.contains(fake) {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    next.run(request).await
}

/// TimeLog's upload: TimeLog replaces each day it gets and answers `{ written, days }`.
async fn ingest(State(fakes): State<Arc<Fakes>>, body: axum::Json<Value>) -> axum::Json<Value> {
    let days = body.0["days"].clone();
    let count = days.as_array().map_or(0, Vec::len);
    fakes.record("timelog", json!({ "upload": body.0, "atMs": now_ms() }));
    axum::Json(json!({ "written": count, "days": days }))
}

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
            (0.5, 4.0, 0, "Good morning. Let's go over the Acme launch."),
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

#[derive(Clone)]
struct FakeApp {
    app: &'static str,
    fakes: Arc<Fakes>,
}

impl FakeApp {
    fn fixture(&self) -> &'static Value {
        &FIXTURES[self.app]
    }

    fn is_write(&self, tool: &str) -> bool {
        let writes = self.fixture()["writes"].as_array();
        writes.is_some_and(|w| w.iter().any(|t| t == tool))
    }

    fn answer(&self, tool: &str, arguments: &Value) -> Option<Value> {
        let state = self.fakes.0.lock().unwrap();
        let calls = || state.received.get(self.app).into_iter().flatten();
        let created = || calls().filter(|call| call["tool"] == "create_person");
        if tool == "create_person" {
            // Like HomeFund: no request id and no check of repeated names, so every call adds one.
            return Some(json!({ "labelId": format!("per-new-{}", created().count()) }));
        }
        if self.is_write(tool) {
            let mut answer = json!({ "ok": true, "id": Uuid::new_v4() });
            // Like HomeFund's debt guard (RF-11): written, with a warning.
            if tool == "record_movement" && arguments["categoryId"] == "cat-debts" {
                answer["warnings"] = json!([{ "code": "debtLikeCategory", "message": "This category reads like a debt payment" }]);
            }
            return Some(answer);
        }
        if tool == "list_persons" {
            let fixture = self.fixture()["reads"][tool]
                .as_array()
                .into_iter()
                .flatten();
            let added = created().enumerate().map(|(n, call)| {
                let arguments = &call["arguments"];
                json!({ "id": format!("per-new-{}", n + 1), "name": arguments["name"], "alreadyOwed": arguments["alreadyOwed"] })
            });
            return Some(Value::Array(fixture.cloned().chain(added).collect()));
        }
        if tool == "list_inbox" && state.inbox {
            // Like HomeFund: a delivery accepted or rejected leaves the Inbox.
            let decided: Vec<String> = calls()
                .filter(|call| {
                    call["tool"] == "accept_deliveries" || call["tool"] == "reject_deliveries"
                })
                .map(|call| call["arguments"].to_string())
                .collect();
            let items = self.fixture()["inbox"].as_array().into_iter().flatten();
            let pending = items.filter(|item| {
                let id = item["id"].as_str().unwrap_or_default();
                !decided.iter().any(|arguments| arguments.contains(id))
            });
            return Some(Value::Array(pending.cloned().collect()));
        }
        let mut answer = self.fixture()["reads"].get(tool).cloned()?;
        // A day answers for the day asked, not the fixture's.
        if tool == "get_day"
            && let Some(date) = arguments.get("date")
        {
            answer["date"] = date.clone();
        }
        Some(answer)
    }
}

impl ServerHandler for FakeApp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let fixture = self.fixture();
        let writes = fixture["writes"].as_array().into_iter().flatten();
        let writes = writes.filter_map(Value::as_str);
        let reads = fixture["reads"].as_object().into_iter().flatten();
        let schema = Map::from_iter([("type".into(), json!("object"))]);
        let tools = writes
            .chain(reads.map(|(name, _)| name.as_str()))
            .map(|name| Tool::new(name, format!("Fake {} {name}", self.app), schema.clone()))
            .collect();
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        self.fakes.record(
            self.app,
            json!({
                "tool": request.name,
                "arguments": request.arguments.clone(),
                "commandId": context.meta.get("nexus/commandId"),
                "atMs": now_ms(),
            }),
        );
        let arguments = Value::Object(request.arguments.unwrap_or_default());
        Ok(match self.answer(&request.name, &arguments) {
            Some(value) => CallToolResult::success(vec![ContentBlock::text(value.to_string())]),
            None => {
                let refusal = json!({ "error": "No such tool in the fake", "code": "otherTool" });
                CallToolResult::error(vec![ContentBlock::text(refusal.to_string())])
            }
        }
        .into())
    }
}

pub fn now_ms() -> u64 {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    since.map_or(0, |d| d.as_millis() as u64)
}
