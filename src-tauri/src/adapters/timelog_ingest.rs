//! TimeLog's upload door (`POST <timelog>/api/ingest`, shelf S01), signed with the session's access token.

use std::time::Duration;

use reqwest::{Client, StatusCode};
use serde_json::Value;

use super::session::Session;
use crate::ports::PortError;

/// The uploader's own timeout.
const TIMEOUT: Duration = Duration::from_secs(30);

/// Sends the uploader's body and returns TimeLog's `{ written, days }`. A 401 refreshes the session once and
/// tries again; a second one is `SignInRequired`. No network, 503 and other server errors are `Unavailable`.
pub async fn send(session: &Session, http: &Client, body: &Value) -> Result<Value, PortError> {
    let ingest = session.timelog_ingest().await?;
    match post(http, &ingest.url, &ingest.token, body).await {
        Err(PortError::SignInRequired(_)) => {
            let token = session.supabase.refresh(&ingest.token).await?;
            post(http, &ingest.url, &token, body).await
        }
        result => result,
    }
}

async fn post(http: &Client, url: &str, token: &str, body: &Value) -> Result<Value, PortError> {
    let response = http
        .post(url)
        .bearer_auth(token)
        .json(body)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| PortError::Unavailable(e.to_string()))?;
    let status = response.status();
    if status.is_success() {
        return response
            .json()
            .await
            .map_err(|e| PortError::Unavailable(e.to_string()));
    }
    // TimeLog names each field it refused; without them one refused day can't be told from another.
    let text: String = response
        .text()
        .await
        .unwrap_or_default()
        .chars()
        .take(1000)
        .collect();
    Err(match status {
        StatusCode::UNAUTHORIZED => PortError::SignInRequired(text),
        StatusCode::BAD_REQUEST | StatusCode::PAYLOAD_TOO_LARGE => {
            PortError::Failed(format!("TimeLog refused the upload: {text}"))
        }
        _ => PortError::Unavailable(format!("TimeLog: {status} {text}")),
    })
}
