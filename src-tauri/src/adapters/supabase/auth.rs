use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::{Mutex, watch};

use crate::ports::{PortError, SecretStore};

const SESSION_KEY: &str = "supabase.session";
/// Refresh this long before the access token expires, so a request never carries a dying token. Above the
/// 90 s at which an embedded website would try to refresh it itself (see `cookies.rs`).
const REFRESH_MARGIN: u64 = 300;
const TIMEOUT: Duration = Duration::from_secs(15);
/// Wait before trying again a refresh that found no network.
const RETRY: Duration = Duration::from_secs(30);
/// The expiry is wall-clock time and a timer can stand still while the PC sleeps: it is looked at again this often,
/// so after a resume the token Claude holds is renewed within a minute, not when the old wait ends.
const RECHECK: Duration = Duration::from_secs(60);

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
    /// The current access token, `None` while signed out.
    token: watch::Sender<Option<String>>,
}

impl SupabaseAuth {
    pub fn new(config: SupabaseConfig, secrets: Arc<dyn SecretStore>) -> Self {
        let auth = Self {
            config,
            http: Client::new(),
            secrets,
            refreshing: Mutex::new(()),
            token: watch::Sender::new(None),
        };
        auth.token
            .send_replace(auth.load().ok().flatten().map(|s| s.access_token));
        auth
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

    /// Signs out here at once, whatever the network does, and then ends every other session of the account, as a lost
    /// phone's: `Unavailable` when Supabase did not answer, so those are still open.
    pub async fn logout(&self) -> Result<(), PortError> {
        let session = self.load().ok().flatten();
        self.sign_out_locally()?;
        let Some(session) = session else {
            return Ok(());
        };
        let token = if session.expires_at > now() {
            Ok(session.access_token)
        } else {
            let renewed = self.renew(&session.refresh_token).await;
            renewed.map(|tokens| tokens.access_token)
        };
        let ended = match token {
            Ok(token) => send(self.post("logout").bearer_auth(token)).await.map(drop),
            Err(e) => Err(e),
        };
        match ended {
            // They were over already.
            Err(PortError::Failed(reason)) => {
                log::warn!("sign out: refused ({reason})");
                Ok(())
            }
            ended => ended,
        }
    }

    pub fn status(&self) -> Result<SessionStatus, PortError> {
        let session = self.load()?;
        Ok(SessionStatus {
            signed_in: session.is_some(),
            email: session.and_then(|s| s.email),
        })
    }

    /// The access token every app accepts (MCP, TimeLog's upload, Realtime, embedded websites), refreshed
    /// first when it is about to expire.
    pub async fn access_token(&self) -> Result<String, PortError> {
        Ok(self.token_unless(None).await?.access_token)
    }

    /// After an app answered 401 to `rejected`: a new token, unless another call already refreshed it.
    pub async fn refresh(&self, rejected: &str) -> Result<String, PortError> {
        Ok(self.token_unless(Some(rejected)).await?.access_token)
    }

    /// Changes on sign-in, every refresh and sign-out.
    pub fn tokens(&self) -> watch::Receiver<Option<String>> {
        self.token.subscribe()
    }

    /// Whose the session is: Supabase's id of the person, which no refresh or new address changes.
    pub fn person(&self) -> Option<String> {
        #[derive(Deserialize)]
        struct Claims {
            sub: String,
        }
        let token = self.token.borrow().clone()?;
        let claims = URL_SAFE_NO_PAD.decode(token.split('.').nth(1)?).ok()?;
        Some(serde_json::from_slice::<Claims>(&claims).ok()?.sub)
    }

    /// Refreshes ahead of expiry for as long as the app runs, so a token already handed out (to Claude)
    /// never dies.
    pub async fn keep_fresh(&self) {
        let mut changes = self.tokens();
        loop {
            let Ok(Some(session)) = self.load() else {
                // Signed out: nothing to refresh until the next sign-in.
                let _ = changes.changed().await;
                continue;
            };
            let wait =
                Duration::from_secs(session.expires_at.saturating_sub(now() + REFRESH_MARGIN))
                    .min(RECHECK);
            if tokio::time::timeout(wait, changes.changed()).await.is_ok() {
                continue;
            }
            if let Err(e) = self.access_token().await {
                log::warn!("session refresh: {e}");
                tokio::time::sleep(RETRY).await;
            }
        }
    }

    /// `access_token` with its expiry, for the websites' session cookie.
    pub async fn fresh_token(&self) -> Result<FreshToken, PortError> {
        self.token_unless(None).await
    }

    async fn token_unless(&self, rejected: Option<&str>) -> Result<FreshToken, PortError> {
        let _guard = self.refreshing.lock().await;
        let session = self
            .load()?
            .ok_or_else(|| PortError::Unavailable("not signed in".into()))?;
        if session.expires_at > now() + REFRESH_MARGIN && rejected != Some(&session.access_token) {
            return Ok(FreshToken {
                access_token: session.access_token,
                expires_at: session.expires_at,
            });
        }
        let renewed = self.renew(&session.refresh_token).await;
        // Signed out meanwhile: what came is nobody's.
        let now_kept = self.load()?.map(|kept| kept.refresh_token);
        if now_kept.as_ref() != Some(&session.refresh_token) {
            return Err(PortError::SignInRequired("signed out".into()));
        }
        let tokens = match renewed {
            // The refresh token was revoked or already used: only a new sign-in helps.
            Err(PortError::Failed(reason)) => {
                self.sign_out_locally()?;
                return Err(PortError::SignInRequired(reason));
            }
            result => result?,
        };
        let fresh = FreshToken {
            access_token: tokens.access_token.clone(),
            expires_at: tokens.expires_at,
        };
        self.save(tokens, session.email)?;
        Ok(fresh)
    }

    async fn renew(&self, refresh_token: &str) -> Result<TokenResponse, PortError> {
        let body = json!({ "refresh_token": refresh_token });
        let tokens = send(self.post("token?grant_type=refresh_token").json(&body)).await?;
        serde_json::from_value(tokens).map_err(failed)
    }

    fn sign_out_locally(&self) -> Result<(), PortError> {
        self.secrets.delete(SESSION_KEY)?;
        self.token.send_replace(None);
        Ok(())
    }

    pub fn config(&self) -> &SupabaseConfig {
        &self.config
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
        self.secrets.set(SESSION_KEY, &json)?;
        self.token.send_replace(Some(session.access_token));
        Ok(())
    }
}

/// No network or a server error waits (`Unavailable`); a refused request (bad code, expired refresh) is `Failed`.
async fn send(request: RequestBuilder) -> Result<Value, PortError> {
    let response = request
        .send()
        .await
        .map_err(|e| PortError::Unavailable(e.to_string()))?;
    let status = response.status();
    // A success whose body was cut (the connection dropped) is no answer: it waits instead of reading as empty.
    let body: Value = match response.bytes().await {
        Ok(bytes) if bytes.is_empty() => Value::Null,
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(body) => body,
            Err(e) if status.is_success() => {
                return Err(PortError::Unavailable(format!(
                    "supabase auth: unreadable answer: {e}"
                )));
            }
            Err(_) => Value::Null,
        },
        Err(e) => return Err(PortError::Unavailable(format!("supabase auth: {e}"))),
    };
    if status.is_server_error() || status.as_u16() == 429 {
        return Err(PortError::Unavailable(format!("supabase auth: {status}")));
    }
    if !status.is_success() {
        let reason = body["error_code"]
            .as_str()
            .or(body["msg"].as_str())
            .or(body["error"].as_str());
        // Not Supabase's answer (a captive portal, a proxy): no network, so a refresh never signs the person out.
        let Some(reason) = reason else {
            return Err(PortError::Unavailable(format!("supabase auth: {status}")));
        };
        return Err(PortError::Failed(reason.to_string()));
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
