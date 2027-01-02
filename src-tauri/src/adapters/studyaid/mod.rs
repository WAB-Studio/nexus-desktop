//! studyAid's server (RF-34): the one way to it. Every request goes to its own address, signed with the single
//! session's access token; a 401 refreshes the session once. Its answers and errors never reach the log: they hold
//! what the student studies.

pub mod events;
pub mod export;
pub mod files;
pub mod proxy;

use std::sync::Arc;
use std::time::Duration;

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderValue};
use reqwest::{Client, Method, RequestBuilder, Response, StatusCode, Url, redirect};
use serde::de::{DeserializeOwned, IgnoredAny};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::mcp::McpServers;
use super::supabase::SupabaseAuth;
use crate::modules::studyaid::ID;
use crate::ports::PortError;
use events::Events;

/// studyAid's `CLIENT_HEADER` and `CONTRACT_VERSION` (`app/shared/protocol.ts`): the contract of the package in
/// `vendor/`, raised with it.
const CLIENT_HEADER: &str = "x-studyaid-client";
const CONTRACT_VERSION: &str = "2";
const CONNECT: Duration = Duration::from_secs(10);
/// A whole answer.
const WHOLE: Duration = Duration::from_secs(60);
/// One that the server holds until a computer has done something.
const HELD: Duration = Duration::from_secs(10 * 60);
/// What a slow connection sends in a second, in bytes: a request with a PDF is given longer.
const SLOW: usize = 100_000;

/// Reaches the UI as `{ code, detail }`; only `refused` has a detail.
#[derive(Debug, Clone, PartialEq, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum StudyAidError {
    /// No connection or no answer: no internet, or the private network is off.
    #[error("unreachable")]
    Unreachable,
    /// What is in front of the server answers for it: a deploy.
    #[error("restarting")]
    Restarting,
    /// Signed out, or a token refused again after a refresh.
    #[error("sign in again")]
    SignInRequired,
    #[error("not a student's account")]
    NotAllowed,
    /// The same, on a server where anyone may become one.
    #[error("not a student yet")]
    NotJoined,
    #[error("this version is too old")]
    UpdateRequired,
    /// No server on fixtures was given to the test run (`testing::fakes::studyaid`).
    #[error("not in this test run")]
    TestRun,
    /// `message` is the server's, for the student.
    #[error("refused with {status}")]
    Refused { status: u16, message: String },
    /// An error of the server's own, or an answer that can't be read.
    #[error("failed")]
    Failed,
}

impl StudyAidError {
    /// The `code` the UI gets.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Unreachable => "unreachable",
            Self::Restarting => "restarting",
            Self::SignInRequired => "sign_in_required",
            Self::NotAllowed => "not_allowed",
            Self::NotJoined => "not_joined",
            Self::UpdateRequired => "update_required",
            Self::TestRun => "test_run",
            Self::Refused { .. } => "refused",
            Self::Failed => "failed",
        }
    }
}

/// For the background jobs, which report `PortError`.
impl From<StudyAidError> for PortError {
    fn from(error: StudyAidError) -> Self {
        let reason = format!("studyAid: {error}");
        match error {
            StudyAidError::Unreachable | StudyAidError::Restarting => Self::Unavailable(reason),
            StudyAidError::SignInRequired => Self::SignInRequired(reason),
            _ => Self::Failed(reason),
        }
    }
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Verb {
    Get,
    Post,
    Put,
    Patch,
    Delete,
}

impl From<Verb> for Method {
    fn from(verb: Verb) -> Self {
        match verb {
            Verb::Get => Self::GET,
            Verb::Post => Self::POST,
            Verb::Put => Self::PUT,
            Verb::Patch => Self::PATCH,
            Verb::Delete => Self::DELETE,
        }
    }
}

/// A JSON request, as the UI asks for it too.
#[derive(Debug, Clone, Deserialize)]
pub struct ApiRequest {
    pub method: Verb,
    /// `/api/…`, encoded.
    pub path: String,
    pub body: Option<Value>,
}

impl ApiRequest {
    pub fn get(path: impl Into<String>) -> Self {
        Self {
            method: Verb::Get,
            path: path.into(),
            body: None,
        }
    }

    fn fill(&self, request: RequestBuilder) -> RequestBuilder {
        match &self.body {
            Some(body) => request.json(body),
            None => request,
        }
    }
}

/// A place on studyAid's server, the only kind the token is sent to: `Backend::api` and `Backend::mcp` make them.
#[derive(Debug, Clone)]
pub struct Address(Url);

/// A whole answer, whatever its status.
pub struct Reply {
    pub status: u16,
    /// Its content type, without parameters.
    pub kind: String,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn accepted(self) -> Result<Self, StudyAidError> {
        match self.status {
            200..=299 => Ok(self),
            status => Err(refusal(status, &self.body)),
        }
    }

    pub fn json<T: DeserializeOwned>(&self) -> Result<T, StudyAidError> {
        serde_json::from_slice(&self.body).map_err(|_| StudyAidError::Failed)
    }

    /// Its JSON as it came, `null` when it answered nothing.
    pub fn json_text(self) -> Result<String, StudyAidError> {
        if self.body.is_empty() {
            return Ok("null".into());
        }
        // Not the server's (a hotel's sign-in page): it would break the page's own parsing.
        self.json::<IgnoredAny>()?;
        String::from_utf8(self.body).map_err(|_| StudyAidError::Failed)
    }
}

/// What a status that is not a success means. The server's errors are `{ error, code? }`; `error` is for the student.
pub fn refusal(status: u16, body: &[u8]) -> StudyAidError {
    #[derive(Deserialize)]
    struct Answer {
        error: String,
        code: Option<String>,
    }
    let answer = serde_json::from_slice::<Answer>(body).ok();
    let code = answer.as_ref().and_then(|a| a.code.as_deref());
    match (status, code) {
        (401, _) => StudyAidError::SignInRequired,
        (403, Some("not_invited")) => StudyAidError::NotAllowed,
        (403, Some("not_joined")) => StudyAidError::NotJoined,
        (403, Some("test_run")) => StudyAidError::TestRun,
        (426, _) => StudyAidError::UpdateRequired,
        (502..=504, _) => StudyAidError::Restarting,
        // 507: their folder is full, which only its text says.
        (400..=499 | 507, _) => answer.map_or(StudyAidError::Failed, |a| StudyAidError::Refused {
            status,
            message: a.error,
        }),
        _ => StudyAidError::Failed,
    }
}

pub struct Backend {
    /// Its address and the token, both the fakes' in a test run.
    mcp: Arc<McpServers>,
    auth: Arc<SupabaseAuth>,
    http: Client,
}

impl Backend {
    pub fn new(mcp: Arc<McpServers>, auth: Arc<SupabaseAuth>) -> Self {
        let http = Client::builder()
            .connect_timeout(CONNECT)
            // A redirect could lead the request, and what it carries, to another address.
            .redirect(redirect::Policy::none())
            .build()
            .expect("a client with fixed options");
        Self { mcp, auth, http }
    }

    /// `path` on the server's API. Refused when it would leave it, whatever way it is written.
    pub fn api(&self, path: &str) -> Result<Address, StudyAidError> {
        let base = self.base()?;
        // Decoded as a proxy might: `/api/..%2fmcp` must not get past one either.
        let plain = path
            .to_ascii_lowercase()
            .replace("%2f", "/")
            .replace("%5c", "/")
            .replace("%2e", ".");
        let plain = plain.split(['?', '#']).next().unwrap_or_default();
        let climbs = plain.split(['/', '\\']).any(|part| part == "..");
        let inside = path
            .strip_prefix('/')
            .filter(|path| path.starts_with("api/") && !climbs);
        let url = inside.and_then(|path| base.join(path).ok());
        url.filter(|url| {
            url.origin() == base.origin() && url.path().starts_with(&format!("{}api/", base.path()))
        })
        .map(Address)
        .ok_or_else(|| {
            log::warn!("studyAid: a path outside its API was refused");
            StudyAidError::Failed
        })
    }

    /// The tools it serves Claude.
    pub fn mcp(&self) -> Result<Address, StudyAidError> {
        let base = self.base()?;
        base.join("mcp")
            .map(Address)
            .map_err(|_| StudyAidError::Failed)
    }

    /// Ending in `/`, or `join` would drop its last part (`/studyaid`, in a test run).
    fn base(&self) -> Result<Url, StudyAidError> {
        let missing = |_| StudyAidError::Failed;
        let base = self.mcp.app_url(ID).map_err(missing)?;
        Url::parse(&format!("{}/", base.trim_end_matches('/'))).map_err(|_| StudyAidError::Failed)
    }

    /// Sends a request and answers as soon as its status is known, whatever it is but a 401: then the session is
    /// refreshed and it is sent once more. `fill` adds the headers and the body, and is called for each time.
    pub async fn open(
        &self,
        method: Method,
        address: &Address,
        fill: impl Fn(RequestBuilder) -> RequestBuilder,
    ) -> Result<Response, StudyAidError> {
        let send = |token: &str| {
            let mut ours = HeaderMap::new();
            let bearer = HeaderValue::from_str(&format!("Bearer {token}"));
            let mut bearer = bearer.map_err(|_| StudyAidError::Failed)?;
            bearer.set_sensitive(true);
            ours.insert(AUTHORIZATION, bearer);
            ours.insert(CLIENT_HEADER, HeaderValue::from_static(CONTRACT_VERSION));
            let request = self.http.request(method.clone(), address.0.clone());
            // Last, so they replace any of `fill`'s.
            Ok(fill(request).headers(ours).send())
        };
        let token = self.mcp.token().await.map_err(|e| self.signed(e))?;
        let response = send(&token)?.await.map_err(unreachable)?;
        if response.status() != StatusCode::UNAUTHORIZED {
            return Ok(response);
        }
        // The fakes' token has nothing to refresh.
        if self.mcp.fake_key().is_some() {
            return Err(StudyAidError::SignInRequired);
        }
        log::info!("studyAid: session refreshed after a 401");
        let token = self.auth.refresh(&token).await;
        let response = send(&token.map_err(|e| self.signed(e))?)?.await;
        match response.map_err(unreachable)? {
            again if again.status() == StatusCode::UNAUTHORIZED => {
                Err(StudyAidError::SignInRequired)
            }
            response => Ok(response),
        }
    }

    /// The whole answer, whatever its status.
    pub async fn send(&self, request: &ApiRequest) -> Result<Reply, StudyAidError> {
        self.within(WHOLE, request).await
    }

    /// `send`, for one that the server holds until a computer has done something.
    pub async fn wait(&self, request: &ApiRequest) -> Result<Reply, StudyAidError> {
        self.within(HELD, request).await
    }

    async fn within(&self, whole: Duration, request: &ApiRequest) -> Result<Reply, StudyAidError> {
        let size = (request.body.as_ref()).map_or(0, |body| body.to_string().len());
        let limit = whole + Duration::from_secs((size / SLOW) as u64);
        self.whole(request.method.into(), &request.path, |r| {
            request.fill(r.timeout(limit))
        })
        .await
    }

    /// `send` with any body: `fill` as in `open`.
    pub async fn whole(
        &self,
        method: Method,
        path: &str,
        fill: impl Fn(RequestBuilder) -> RequestBuilder,
    ) -> Result<Reply, StudyAidError> {
        let address = self.api(path)?;
        let fill = |request: RequestBuilder| fill(request.timeout(WHOLE));
        let response = self.open(method, &address, fill).await?;
        let kind = response.headers().get(CONTENT_TYPE);
        let kind = kind.and_then(|kind| kind.to_str().ok()).unwrap_or_default();
        Ok(Reply {
            status: response.status().as_u16(),
            kind: kind.split(';').next().unwrap_or_default().trim().into(),
            body: response.bytes().await.map_err(unreachable)?.into(),
        })
    }

    /// `GET path`, read as `T`.
    pub async fn read<T: DeserializeOwned>(&self, path: &str) -> Result<T, StudyAidError> {
        self.send(&ApiRequest::get(path)).await?.accepted()?.json()
    }

    /// The events a request answers, once it was accepted.
    pub async fn events(&self, request: &ApiRequest) -> Result<Events, StudyAidError> {
        let address = self.api(&request.path)?;
        let open = self.open(request.method.into(), &address, |r| request.fill(r));
        let response = tokio::time::timeout(events::SILENCE, open)
            .await
            .map_err(|_| StudyAidError::Unreachable)??;
        let status = response.status();
        if !status.is_success() {
            let body = response.bytes().await.map_err(unreachable)?;
            return Err(refusal(status.as_u16(), &body));
        }
        Ok(Events::of(response))
    }

    /// Why there is no token.
    fn signed(&self, error: PortError) -> StudyAidError {
        match error {
            PortError::SignInRequired(_) => StudyAidError::SignInRequired,
            _ if self.auth.tokens().borrow().is_none() => StudyAidError::SignInRequired,
            PortError::Unavailable(_) => StudyAidError::Unreachable,
            _ => StudyAidError::Failed,
        }
    }
}

fn unreachable(error: reqwest::Error) -> StudyAidError {
    // Without its address, which is not to be written anywhere.
    log::info!("studyAid: no answer: {}", error.without_url());
    StudyAidError::Unreachable
}
