//! Google sign-in for an installed app, as the uploader does it: authorization code back to a loopback
//! redirect with PKCE (S256), offline access for a refresh token. One OAuth client for Gmail (read-only) and Drive
//! (`drive.file`, RF-66), each with its own refresh token.

use std::collections::HashMap;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::{Client, RequestBuilder};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::{Url, form_urlencoded};
use uuid::Uuid;

use crate::i18n;
use crate::ports::PortError;

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
pub const GMAIL_SCOPE: &str = "https://www.googleapis.com/auth/gmail.readonly";
/// Only the files Nexus itself created (RF-66).
pub const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
/// Time the person has to choose the account and approve in the browser.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);
pub(super) const TIMEOUT: Duration = Duration::from_secs(30);
/// How long a connection to the loopback redirect may take to send its request.
const REQUEST_WAIT: Duration = Duration::from_secs(5);

/// A "Desktop app" OAuth client, given at build time so it is never in the repository. Google calls an installed
/// app's secret non-confidential, but it still has to go with every token request.
fn client() -> Result<(&'static str, &'static str), PortError> {
    match (
        option_env!("NEXUS_GOOGLE_CLIENT_ID"),
        option_env!("NEXUS_GOOGLE_CLIENT_SECRET"),
    ) {
        (Some(id), Some(secret)) => Ok((id, secret)),
        _ => Err(PortError::Failed(
            "no Google OAuth client in this build".into(),
        )),
    }
}

#[derive(Deserialize)]
pub struct Tokens {
    pub access_token: String,
    pub expires_in: u64,
    pub refresh_token: Option<String>,
}

/// What a sign-in asks for: the scope, the account to suggest and the text key of the page the browser lands on.
pub struct Request<'a> {
    pub scope: &'a str,
    pub login_hint: Option<&'a str>,
    pub page: &'a str,
}

/// Opens Google's consent page with `open` and waits for the browser to come back.
pub async fn authorize(
    http: &Client,
    request: Request<'_>,
    open: impl FnOnce(&str),
) -> Result<Tokens, PortError> {
    let (id, secret) = client()?;
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(failed)?;
    let redirect = format!("http://{}", listener.local_addr().map_err(failed)?);
    let state = Uuid::new_v4().simple().to_string();
    let verifier = verifier()?;
    let code_challenge = challenge(&verifier);
    let mut params: Vec<(&str, &str)> = vec![
        ("client_id", id),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("scope", request.scope),
        // The grant keeps the other scope already given to this client (Gmail and Drive share it).
        ("include_granted_scopes", "true"),
        ("access_type", "offline"),
        // Without it, a second connection of the same account gets no refresh token.
        ("prompt", "consent"),
        ("state", &state),
        ("code_challenge", &code_challenge),
        ("code_challenge_method", "S256"),
    ];
    if let Some(hint) = request.login_hint {
        params.push(("login_hint", hint));
    }
    let url = Url::parse_with_params(AUTH_URL, params).map_err(failed)?;
    open(url.as_str());

    let query = tokio::time::timeout(SIGN_IN_TIMEOUT, callback(&listener, request.page))
        .await
        .map_err(|_| PortError::Failed("google sign-in timed out".into()))??;
    let reply: HashMap<String, String> = form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();
    let code = match (reply.get("state"), reply.get("code")) {
        (Some(returned), Some(code)) if *returned == state => code,
        _ => return Err(PortError::Failed("google consent not given".into())),
    };
    token(
        http,
        &[
            ("code", code),
            ("client_id", id),
            ("client_secret", secret),
            ("redirect_uri", &redirect),
            ("code_verifier", &verifier),
            ("grant_type", "authorization_code"),
        ],
    )
    .await
}

pub async fn refresh(http: &Client, refresh_token: &str) -> Result<Tokens, PortError> {
    let (id, secret) = client()?;
    token(
        http,
        &[
            ("client_id", id),
            ("client_secret", secret),
            ("refresh_token", refresh_token),
            ("grant_type", "refresh_token"),
        ],
    )
    .await
}

async fn token(http: &Client, params: &[(&str, &str)]) -> Result<Tokens, PortError> {
    let body = super::send(form(http.post(TOKEN_URL), params)).await?;
    serde_json::from_value::<Tokens>(body).map_err(failed)
}

// reqwest's `form` is behind a feature; the body is built here instead.
fn form(request: RequestBuilder, params: &[(&str, &str)]) -> RequestBuilder {
    let body = form_urlencoded::Serializer::new(String::new())
        .extend_pairs(params)
        .finish();
    request
        .header("content-type", "application/x-www-form-urlencoded")
        .body(body)
        .timeout(TIMEOUT)
}

/// Waits for the browser's `GET /?code=…&state=…` (or `?error=…`), answers it with a plain page and returns
/// the query.
async fn callback(listener: &TcpListener, page: &str) -> Result<String, PortError> {
    loop {
        let (mut stream, _) = listener.accept().await.map_err(failed)?;
        let mut buffer = vec![0; 8192];
        // A connection that sends nothing (a browser's preconnect) or breaks must not keep the real redirect waiting.
        let Ok(Ok(read)) = tokio::time::timeout(REQUEST_WAIT, stream.read(&mut buffer)).await
        else {
            continue;
        };
        let request = String::from_utf8_lossy(&buffer[..read]);
        let query = request
            .split_whitespace()
            .nth(1)
            .and_then(|path| path.split_once('?'))
            .map(|(_, query)| query.to_string())
            .filter(|query| query.contains("code=") || query.contains("error="));
        let Some(query) = query else {
            // The browser tab only misses a page: the sign-in waits for the next request.
            let _ = stream
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                .await;
            continue;
        };
        let body = i18n::text(page);
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        // The code is already read; a tab closed early only misses the "you can close this" page.
        let _ = stream.write_all(response.as_bytes()).await;
        return Ok(query);
    }
}

/// PKCE's code verifier (RFC 7636): 32 random bytes as 43 base64url characters. Without it, a code stolen on
/// its way back to the loopback redirect can't be traded for tokens.
fn verifier() -> Result<String, PortError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(failed)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn failed(e: impl ToString) -> PortError {
    PortError::Failed(e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_uses_s256_over_a_fresh_verifier() {
        assert_eq!(
            challenge("dBjftJeZ4CVP-mJ92K1fGrS3DRf0x1NGs0vfmHtNUyI"),
            "pObEuScXgSEAUUyYcZD95Cc17zKRqueF3nEwban-sXw"
        );
        let verifier = verifier().unwrap();
        assert_eq!(verifier.len(), 43);
        assert!(
            verifier
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        );
        assert_ne!(verifier, super::verifier().unwrap());
    }
}
