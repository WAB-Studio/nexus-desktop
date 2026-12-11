//! Nodex's trash door (`POST <nodex>/api/notes/{id}/trash`, shelf RC-105), signed with the session's access token. No
//! MCP tool deletes in Nodex, so this is the one REST call Nexus makes to it.

use std::time::Duration;

use reqwest::{Client, StatusCode};

use super::session::Session;
use crate::ports::PortError;

const TIMEOUT: Duration = Duration::from_secs(30);

/// Moves the note to Nodex's trash. A note Nodex no longer has (404) counts as gone too. A 401 refreshes the session
/// once and tries again, as TimeLog's upload does; a second one is `SignInRequired`.
pub async fn trash(session: &Session, http: &Client, note_id: &str) -> Result<(), PortError> {
    let url = format!(
        "{}/api/notes/{note_id}/trash",
        session.mcp.app_url("nodex")?
    );
    let token = session.mcp.token().await?;
    match post(http, &url, &token).await {
        Err(PortError::SignInRequired(_)) => {
            let token = session.supabase.refresh(&token).await?;
            post(http, &url, &token).await
        }
        result => result,
    }
}

async fn post(http: &Client, url: &str, token: &str) -> Result<(), PortError> {
    let response = http
        .post(url)
        .bearer_auth(token)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| PortError::Unavailable(e.to_string()))?;
    match response.status() {
        status if status.is_success() => Ok(()),
        StatusCode::NOT_FOUND => Ok(()),
        StatusCode::UNAUTHORIZED => Err(PortError::SignInRequired("Nodex: 401".into())),
        status => Err(PortError::Unavailable(format!("Nodex: {status}"))),
    }
}
