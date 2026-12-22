//! studyAid in a test run (RNF-07): the server on its fixtures that whoever tests started on this PC, whose address and
//! token come from the environment, in debug builds only. Everything passes to it as it comes, with that token on the way,
//! so the module's own client is what is tested. Without one, the module says it is not there in a test run.

use std::future::ready;
use std::io;
use std::sync::{Arc, LazyLock};

use axum::Json;
use axum::body::{self, Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures_util::{StreamExt, TryStreamExt, stream};
use reqwest::{Client, Url};
use serde_json::{Value, json};
use tokio::sync::Notify;

use super::{Fakes, now_ms};
use crate::adapters::mcp::FAKE_TOKEN;

const URL: &str = "NEXUS_STUDYAID_FIXTURES_URL";
const TOKEN: &str = "NEXUS_STUDYAID_FIXTURES_TOKEN";
/// The server's own, its largest.
const BODY_LIMIT: usize = 32 * 1024 * 1024;
/// What `read_state` keeps of a request's body.
const KEPT_BODY: usize = 4 * 1024;

/// It is on this PC, and nothing limits how long it may take: the module's client does.
static HTTP: LazyLock<Client> = LazyLock::new(|| {
    let client = Client::builder().no_proxy();
    client.build().expect("a client with fixed options")
});

/// The server on its fixtures.
#[derive(Clone)]
pub struct Fixtures {
    url: Url,
    token: String,
}

impl Fixtures {
    /// Only this PC's: a student's server is never the one of a test run.
    pub fn new(url: &str, token: &str) -> Option<Self> {
        let url = Url::parse(url).ok()?;
        let here = ["127.0.0.1", "localhost", "[::1]"].contains(&url.host_str()?);
        (here && url.scheme() == "http").then(|| Self {
            url,
            token: token.into(),
        })
    }

    pub fn given() -> Option<Self> {
        if !cfg!(debug_assertions) {
            return None;
        }
        let (url, token) = (std::env::var(URL).ok()?, std::env::var(TOKEN).ok()?);
        let fixtures = Self::new(&url, &token);
        if fixtures.is_none() {
            log::warn!("{URL} is not an address of this PC: studyAid is not in this test run");
        }
        fixtures
    }
}

/// How its server refuses every request in a scenario.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Refuses {
    Outdated,
    NotInvited,
}

#[derive(Default)]
pub struct StudyAid {
    fixtures: Option<Fixtures>,
    refuses: Option<Refuses>,
    /// Told when the scenario changes: what was being said breaks there, as when a server goes.
    changed: Arc<Notify>,
}

impl Fakes {
    pub fn with_studyaid(self, fixtures: Option<Fixtures>) -> Self {
        self.0.lock().unwrap().studyaid.fixtures = fixtures;
        self
    }

    pub fn refuse_studyaid(&self, refuses: Option<Refuses>) {
        let studyaid = &mut self.0.lock().unwrap().studyaid;
        studyaid.refuses = refuses;
        studyaid.changed.notify_waiters();
    }
}

/// `/studyaid/…`
pub(super) async fn pass(State(fakes): State<Arc<Fakes>>, request: Request) -> Response {
    let (fixtures, refuses, changed) = {
        let studyaid = &fakes.0.lock().unwrap().studyaid;
        (
            studyaid.fixtures.clone(),
            studyaid.refuses,
            studyaid.changed.clone(),
        )
    };
    let token = request.headers().get(header::AUTHORIZATION);
    if token.is_none_or(|token| token != &format!("Bearer {FAKE_TOKEN}")) {
        return refusal(401, "signed_out");
    }
    match refuses {
        Some(Refuses::Outdated) => return refusal(426, "client_outdated"),
        Some(Refuses::NotInvited) => return refusal(403, "not_invited"),
        None => {}
    }
    let Some(Fixtures { mut url, token }) = fixtures else {
        return refusal(403, "test_run");
    };
    let (parts, sent) = request.into_parts();
    let Ok(sent) = body::to_bytes(sent, BODY_LIMIT).await else {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    };
    let path = parts.uri.path();
    let path = path.strip_prefix("/studyaid").unwrap_or(path);
    url.set_path(path);
    url.set_query(parts.uri.query());
    let cut = stream::once(changed.notified_owned()).map(|()| Some(Err(broken())));
    let answer = HTTP
        .request(parts.method.clone(), url)
        .headers(passing(&parts.headers))
        .bearer_auth(token)
        .body(sent.clone())
        .send()
        .await;
    let status = match &answer {
        Ok(answer) => answer.status(),
        Err(_) => StatusCode::BAD_GATEWAY,
    };
    // What the module writes, not what it reads nor that it is there.
    if parts.method != Method::GET && !path.ends_with("/alive") {
        let body = (sent.len() <= KEPT_BODY)
            .then(|| serde_json::from_slice::<Value>(&sent).ok())
            .flatten();
        let method = parts.method.as_str();
        let call = json!({ "method": method, "path": path, "status": status.as_u16(), "body": body, "atMs": now_ms() });
        fakes.record("studyaid", call);
    }
    let Ok(answer) = answer else {
        return status.into_response();
    };
    let headers = passing(answer.headers());
    let said = answer.bytes_stream().map_err(io::Error::other).map(Some);
    let said = said.chain(stream::iter([None]));
    let said = stream::select(said, cut).scan((), |(), said| ready(said));
    (status, headers, Body::from_stream(said)).into_response()
}

/// A server that is off: the connection breaks with no answer that can be read.
pub(super) fn off() -> Response {
    let broken = stream::iter([Err::<Bytes, _>(broken())]);
    (StatusCode::SERVICE_UNAVAILABLE, Body::from_stream(broken)).into_response()
}

fn broken() -> io::Error {
    io::ErrorKind::ConnectionReset.into()
}

/// All but what is of each connection.
fn passing(headers: &HeaderMap) -> HeaderMap {
    let mut headers = headers.clone();
    for own in [
        header::HOST,
        header::CONNECTION,
        header::CONTENT_LENGTH,
        header::TRANSFER_ENCODING,
        header::AUTHORIZATION,
    ] {
        headers.remove(own);
    }
    headers
}

fn refusal(status: u16, code: &str) -> Response {
    let status = StatusCode::from_u16(status).expect("a valid status");
    let error = "The test run's studyAid refused it.";
    (status, Json(json!({ "error": error, "code": code }))).into_response()
}
