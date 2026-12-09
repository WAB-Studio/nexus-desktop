use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::Mutex;

use crate::ports::{PortError, SecretStore};

const SESSION_KEY: &str = "supabase.session";
/// Refresh this long before the access token expires, so a request never carries a dying token. Above the
/// 90 s at which an embedded website would try to refresh it itself (see `cookies.rs`).
const REFRESH_MARGIN: u64 = 300;
const TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupabaseConfig {
    pub url: String,
    /// Public by design (it ships in every app's web page); row-level security guards the data.
    pub publishable_key: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatus {
    pub signed_in: bool,
    pub email: Option<String>,
}

pub struct FreshToken {
    pub access_token: String,
    /// Unix seconds.
    pub expires_at: u64,
}

impl FreshToken {
    /// Until `fresh_token` would hand out a new token.
    pub fn renew_in(&self) -> Duration {
        Duration::from_secs(self.expires_at.saturating_sub(now() + REFRESH_MARGIN))
    }
}

#[derive(Serialize, Deserialize)]
struct Session {
    access_token: String,
    refresh_token: String,
    /// Unix seconds.
    expires_at: u64,
    email: Option<String>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: String,
    expires_at: u64,
    user: Option<User>,
}

#[derive(Deserialize)]
struct User {
    email: Option<String>,
}

/// Supabase Auth (GoTrue REST) with the apps' sign-in: an emailed one-time code, no password.
/// Tokens live only in the `SecretStore` (RNF-05).
pub struct SupabaseAuth {
    config: SupabaseConfig,
    http: Client,
    secrets: Arc<dyn SecretStore>,
    /// Supabase rotates the refresh token on each use: two refreshes at once would sign the person out.
    refreshing: Mutex<()>,
}

impl SupabaseAuth {
    pub fn new(config: SupabaseConfig, secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            config,
            http: Client::new(),
            secrets,
            refreshing: Mutex::new(()),
        }
    }

    /// Only people the apps already allow get a code: no account is created.
    pub async fn send_code(&self, email: &str) -> Result<(), PortError> {
        let body = json!({ "email": email, "create_user": false });
        send(self.post("otp").json(&body)).await.map(drop)
    }

    pub async fn login(&self, email: &str, code: &str) -> Result<SessionStatus, PortError> {
        let body = json!({ "type": "email", "email": email, "token": code });
        let tokens = send(self.post("verify").json(&body)).await?;
        self.save(serde_json::from_value(tokens).map_err(failed)?, None)?;
        self.status()
    }

    /// Best effort on the server; locally the tokens are always gone.
    pub async fn logout(&self) -> Result<(), PortError> {
        if let Some(session) = self.load()? {
            let _ = send(self.post("logout").bearer_auth(session.access_token)).await;
        }
        self.secrets.delete(SESSION_KEY)
    }

    pub fn status(&self) -> Result<SessionStatus, PortError> {
        let session = self.load()?;
        Ok(SessionStatus {
            signed_in: session.is_some(),
            email: session.and_then(|s| s.email),
        })
    }

    /// The person's JWT, refreshed first when it is about to expire (Realtime, embedded websites).
    pub async fn access_token(&self) -> Result<String, PortError> {
        Ok(self.fresh_token().await?.access_token)
    }

    /// `access_token` with its expiry, for the websites' session cookie.
    pub async fn fresh_token(&self) -> Result<FreshToken, PortError> {
        let _guard = self.refreshing.lock().await;
        let session = self
            .load()?
            .ok_or_else(|| PortError::Unavailable("not signed in".into()))?;
        if session.expires_at > now() + REFRESH_MARGIN {
            return Ok(FreshToken {
                access_token: session.access_token,
                expires_at: session.expires_at,
            });
        }
        let body = json!({ "refresh_token": session.refresh_token });
        let tokens = send(self.post("token?grant_type=refresh_token").json(&body)).await?;
        let tokens: TokenResponse = serde_json::from_value(tokens).map_err(failed)?;
        let fresh = FreshToken {
            access_token: tokens.access_token.clone(),
            expires_at: tokens.expires_at,
        };
        self.save(tokens, session.email)?;
        Ok(fresh)
    }

    pub fn project_url(&self) -> &str {
        &self.config.url
    }

    fn post(&self, path: &str) -> RequestBuilder {
        self.http
            .post(format!("{}/auth/v1/{path}", self.config.url))
            .header("apikey", &self.config.publishable_key)
            .timeout(TIMEOUT)
    }

    fn load(&self) -> Result<Option<Session>, PortError> {
        self.secrets
            .get(SESSION_KEY)?
            .map(|json| serde_json::from_str(&json).map_err(failed))
            .transpose()
    }

    fn save(&self, tokens: TokenResponse, email: Option<String>) -> Result<(), PortError> {
        let session = Session {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: tokens.expires_at,
            email: tokens.user.and_then(|u| u.email).or(email),
        };
        let json = serde_json::to_string(&session).map_err(failed)?;
        self.secrets.set(SESSION_KEY, &json)
    }
}

/// No network or a server error waits (`Unavailable`); a refused request (bad code, expired refresh) is `Failed`.
async fn send(request: RequestBuilder) -> Result<Value, PortError> {
    let response = request
        .send()
        .await
        .map_err(|e| PortError::Unavailable(e.to_string()))?;
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if status.is_server_error() || status.as_u16() == 429 {
        return Err(PortError::Unavailable(format!("supabase auth: {status}")));
    }
    if !status.is_success() {
        let reason = body["error_code"].as_str().or(body["msg"].as_str());
        return Err(PortError::Failed(
            reason.unwrap_or(status.as_str()).to_string(),
        ));
    }
    Ok(body)
}

pub(super) fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn failed(e: impl ToString) -> PortError {
    PortError::Failed(e.to_string())
}
