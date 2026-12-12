//! The Gmail accounts read-only (RF-14), each connected with Google's installed-app OAuth. Each refresh token lives
//! only in the `SecretStore` (RNF-05), under its own key, plus an index of the addresses; access tokens only in
//! memory.

pub mod drive;
mod oauth;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use base64::Engine;
use base64::alphabet::URL_SAFE;
use base64::engine::{DecodePaddingMode, GeneralPurpose, GeneralPurposeConfig};
use reqwest::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::Mutex;
use url::Url;

use crate::ports::mail::{Email, Mailbox};
use crate::ports::{PortError, SecretStore};

const GMAIL_URL: &str = "https://gmail.googleapis.com/gmail/v1/users/me";
/// Up to 0.1.18 the one account was kept here; the first read moves it into the list.
const LEGACY_KEY: &str = "google.gmail";
/// The connected addresses, in the order they were added.
const INDEX_KEY: &str = "google.gmail.accounts";
/// Renew a little before Google's hour runs out.
const EXPIRY_MARGIN: Duration = Duration::from_secs(60);
/// Gmail sends part bodies as base64url, with or without padding.
const BASE64: GeneralPurpose = GeneralPurpose::new(
    &URL_SAFE,
    GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent),
);

#[derive(Serialize, Deserialize)]
struct Account {
    address: String,
    refresh_token: String,
}

/// An address never collides with the index key: it has an `@`.
fn account_key(address: &str) -> String {
    format!("{LEGACY_KEY}.{address}")
}

pub struct Gmail {
    secrets: Arc<dyn SecretStore>,
    http: Client,
    /// Per address.
    access: Mutex<HashMap<String, (String, Instant)>>,
}

impl Gmail {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            secrets,
            http: Client::new(),
            access: Mutex::new(HashMap::new()),
        }
    }

    /// Adds an account; the same address again only renews its token. Returns its address.
    pub async fn add(&self, open: impl FnOnce(&str)) -> Result<String, PortError> {
        let request = oauth::Request {
            scope: oauth::GMAIL_SCOPE,
            login_hint: None,
            page: "gmail.connectedPage",
        };
        let tokens = oauth::authorize(&self.http, request, open).await?;
        let refresh_token = tokens
            .refresh_token
            .ok_or_else(|| PortError::Failed("google returned no refresh token".into()))?;
        let profile = get(&self.http, &tokens.access_token, "profile", &[]).await?;
        let address = profile["emailAddress"]
            .as_str()
            .ok_or_else(|| PortError::Failed("gmail: no address".into()))?
            .trim()
            .to_lowercase();
        self.migrate()?;
        self.save(&Account {
            address: address.clone(),
            refresh_token,
        })?;
        self.access.lock().await.remove(&address);
        Ok(address)
    }

    /// Forgets the account on this PC only. Revoking would also end Drive's grant (RF-66): both share the client.
    pub async fn remove(&self, address: &str) -> Result<(), PortError> {
        self.access.lock().await.remove(address);
        self.secrets.delete(&account_key(address))?;
        let index: Vec<String> = self.index()?.into_iter().filter(|a| a != address).collect();
        self.secrets
            .set(INDEX_KEY, &serde_json::to_string(&index).map_err(failed)?)
    }

    /// The connected addresses, the one from before several accounts included.
    pub fn addresses(&self) -> Result<Vec<String>, PortError> {
        self.migrate()?;
        self.index()
    }

    /// One account's mailbox, for the reader.
    pub fn mailbox(&self, address: &str) -> AccountMailbox<'_> {
        AccountMailbox {
            gmail: self,
            address: address.to_string(),
        }
    }

    /// The single account of 0.1.18 and before joins the list with its token, so no one connects again. Written
    /// before the old key is deleted: a crash halfway only repeats it.
    fn migrate(&self) -> Result<(), PortError> {
        let Some(json) = self.secrets.get(LEGACY_KEY)? else {
            return Ok(());
        };
        self.save(&serde_json::from_str(&json).map_err(failed)?)?;
        self.secrets.delete(LEGACY_KEY)
    }

    fn save(&self, account: &Account) -> Result<(), PortError> {
        let json = serde_json::to_string(account).map_err(failed)?;
        self.secrets.set(&account_key(&account.address), &json)?;
        let mut index = self.index()?;
        if !index.contains(&account.address) {
            index.push(account.address.clone());
            let json = serde_json::to_string(&index).map_err(failed)?;
            self.secrets.set(INDEX_KEY, &json)?;
        }
        Ok(())
    }

    fn index(&self) -> Result<Vec<String>, PortError> {
        self.secrets.get(INDEX_KEY)?.map_or(Ok(Vec::new()), |json| {
            serde_json::from_str(&json).map_err(failed)
        })
    }

    fn account(&self, address: &str) -> Result<Option<Account>, PortError> {
        self.secrets
            .get(&account_key(address))?
            .map(|json| serde_json::from_str(&json).map_err(failed))
            .transpose()
    }

    async fn token(&self, address: &str) -> Result<String, PortError> {
        let mut access = self.access.lock().await;
        if let Some((token, until)) = access.get(address)
            && Instant::now() < *until
        {
            return Ok(token.clone());
        }
        let account = self
            .account(address)?
            .ok_or_else(|| PortError::Unavailable("gmail account not connected".into()))?;
        let tokens = oauth::refresh(&self.http, &account.refresh_token).await?;
        let until = Instant::now() + Duration::from_secs(tokens.expires_in) - EXPIRY_MARGIN;
        access.insert(address.to_string(), (tokens.access_token.clone(), until));
        Ok(tokens.access_token)
    }

    async fn search_pages(&self, address: &str, query: &str) -> Result<Vec<String>, PortError> {
        let token = self.token(address).await?;
        let mut ids = Vec::new();
        let mut page = String::new();
        loop {
            let mut params = vec![("q", query), ("maxResults", "100")];
            if !page.is_empty() {
                params.push(("pageToken", &page));
            }
            let result = get(&self.http, &token, "messages", &params).await?;
            let found = result["messages"].as_array().into_iter().flatten();
            ids.extend(found.filter_map(|m| m["id"].as_str().map(str::to_string)));
            match result["nextPageToken"].as_str() {
                Some(next) => page = next.to_string(),
                None => return Ok(ids),
            }
        }
    }

    /// An access token Google refused is dropped, so the next round asks for a new one instead of reusing it.
    async fn forget_refused<T>(&self, address: &str, result: &Result<T, PortError>) {
        if let Err(PortError::SignInRequired(_)) = result {
            self.access.lock().await.remove(address);
        }
    }
}

pub struct AccountMailbox<'a> {
    gmail: &'a Gmail,
    address: String,
}

#[async_trait]
impl Mailbox for AccountMailbox<'_> {
    async fn search(&self, query: &str) -> Result<Vec<String>, PortError> {
        let found = self.gmail.search_pages(&self.address, query).await;
        self.gmail.forget_refused(&self.address, &found).await;
        found
    }

    async fn read(&self, id: &str) -> Result<Email, PortError> {
        let token = self.gmail.token(&self.address).await?;
        let message = get(
            &self.gmail.http,
            &token,
            &format!("messages/{id}"),
            &[("format", "full")],
        )
        .await;
        self.gmail.forget_refused(&self.address, &message).await;
        Ok(email(&message?["payload"]))
    }
}

/// The subject and every `text/plain` and `text/html` part of a `format=full` message, as the uploader sends them,
/// and its `Message-ID`, the same in every mailbox the receipt reached.
fn email(payload: &Value) -> Email {
    let (mut text, mut html) = (Vec::new(), Vec::new());
    parts(payload, &mut text, &mut html);
    Email {
        subject: header(payload, "subject").unwrap_or_default().to_string(),
        text: text.join("\n"),
        html: html.join("\n"),
        message_id: header(payload, "message-id").map(str::to_string),
    }
}

fn header<'a>(payload: &'a Value, name: &str) -> Option<&'a str> {
    payload["headers"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|h| {
            h["name"]
                .as_str()
                .is_some_and(|n| n.eq_ignore_ascii_case(name))
        })
        .and_then(|h| h["value"].as_str())
}

fn parts(part: &Value, text: &mut Vec<String>, html: &mut Vec<String>) {
    let body = part["body"]["data"]
        .as_str()
        .and_then(|data| BASE64.decode(data).ok())
        .map(|bytes| decode(&bytes, latin1(part)));
    match (part["mimeType"].as_str(), body) {
        (Some("text/plain"), Some(body)) => text.push(body),
        (Some("text/html"), Some(body)) => html.push(body),
        _ => {}
    }
    for child in part["parts"].as_array().into_iter().flatten() {
        parts(child, text, html);
    }
}

/// Whether the part's `Content-Type` says ISO-8859-1 or Windows-1252, as many banks' emails still do.
fn latin1(part: &Value) -> bool {
    part["headers"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|h| {
            h["name"]
                .as_str()
                .is_some_and(|n| n.eq_ignore_ascii_case("content-type"))
        })
        .filter_map(|h| h["value"].as_str())
        .any(|value| {
            let value = value.to_ascii_lowercase();
            ["iso-8859-1", "latin1", "windows-1252"]
                .iter()
                .any(|charset| value.contains(charset))
        })
}

/// UTF-8 unless the part said Latin-1: read as UTF-8, its accents («transacción») were lost to U+FFFD. Windows-1252
/// differs only in a few symbols (€, “”), close enough for a receipt.
fn decode(bytes: &[u8], latin1: bool) -> String {
    match latin1 {
        true => bytes.iter().map(|&b| char::from(b)).collect(),
        false => String::from_utf8_lossy(bytes).into_owned(),
    }
}

async fn get(
    http: &Client,
    token: &str,
    path: &str,
    params: &[(&str, &str)],
) -> Result<Value, PortError> {
    let url = Url::parse_with_params(&format!("{GMAIL_URL}/{path}"), params).map_err(failed)?;
    send(http.get(url).bearer_auth(token).timeout(oauth::TIMEOUT)).await
}

/// A server error, a rate limit (429, or 403 over quota) or no network waits for the next round
/// (`Unavailable`); any other refusal is `Failed`.
async fn send(request: RequestBuilder) -> Result<Value, PortError> {
    let response = request
        .send()
        .await
        .map_err(|e| PortError::Unavailable(format!("google: {e}")))?;
    let status = response.status();
    // A success whose body was cut (the connection dropped) is no answer: it waits instead of reading as empty.
    let body: Value = match response.bytes().await {
        Ok(bytes) if bytes.is_empty() => Value::Null,
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(body) => body,
            Err(e) if status.is_success() => {
                return Err(PortError::Unavailable(format!(
                    "google: unreadable answer: {e}"
                )));
            }
            Err(_) => Value::Null,
        },
        Err(e) => return Err(PortError::Unavailable(format!("google: {e}"))),
    };
    let reason = body["error"]["errors"][0]["reason"].as_str().unwrap_or("");
    let quota =
        status.as_u16() == 403 && (reason.contains("ateLimitExceeded") || reason.contains("uota"));
    if status.is_server_error() || status.as_u16() == 429 || quota {
        return Err(PortError::Unavailable(format!("google: {status}")));
    }
    // Access revoked (Google account settings, a password change) or expired: only connecting again fixes it, and
    // the Sync view says so instead of "the app refused it".
    if status.as_u16() == 401 || body["error"].as_str() == Some("invalid_grant") {
        return Err(PortError::SignInRequired(format!("google: {status}")));
    }
    if !status.is_success() {
        return Err(PortError::Failed(format!("google: {status}")));
    }
    Ok(body)
}

fn failed(e: impl ToString) -> PortError {
    PortError::Failed(e.to_string())
}
