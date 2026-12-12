//! Nodex's own doors to its trash (shelf RC-105): `POST <nodex>/api/notas/{id}/papelera` and `/restaurar`, signed with
//! the session's access token. No Nodex MCP tool trashes or restores (shelf RC-38), so these are Nexus's only REST
//! calls to Nodex.

use std::time::Duration;

use reqwest::{Client, StatusCode};
use uuid::Uuid;

use super::session::Session;
use crate::ports::PortError;

const TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy)]
pub enum Door {
    Trash,
    Restore,
}

/// What Nodex answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer {
    /// 200: in the trash (or already there), or back from it (or already back).
    Done,
    /// 404: the person has no such note: purged from the trash, or never theirs.
    NotFound,
    /// 409 on a restore: another note took the title meanwhile.
    TitleTaken,
}

/// A 401 refreshes the session once and tries again; a second one is `SignInRequired`. A 400 is `Failed`; no network,
/// 503 and other server errors are `Unavailable`.
pub async fn send(session: &Session, note_id: &str, door: Door) -> Result<Answer, PortError> {
    // The id goes in the path: only one Nodex gave.
    let note_id = Uuid::parse_str(note_id)
        .map_err(|_| PortError::Failed(format!("{note_id:?} is not a Nodex note id")))?;
    let path = match door {
        Door::Trash => "papelera",
        Door::Restore => "restaurar",
    };
    let url = format!(
        "{}/api/notas/{note_id}/{path}",
        session.mcp.app_url("nodex")?
    );
    let http = Client::new();
    let token = session.mcp.token().await?;
    match post(&http, &url, &token).await {
        Err(PortError::SignInRequired(_)) => {
            let token = session.supabase.refresh(&token).await?;
            post(&http, &url, &token).await
        }
        answer => answer,
    }
}

async fn post(http: &Client, url: &str, token: &str) -> Result<Answer, PortError> {
    let response = http
        .post(url)
        .bearer_auth(token)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| PortError::Unavailable(e.to_string()))?;
    let status = response.status();
    if status.is_success() {
        return Ok(Answer::Done);
    }
    // Nodex's body is `{ "error": <code> }`, never the note's text.
    let text: String = response
        .text()
        .await
        .unwrap_or_default()
        .chars()
        .take(200)
        .collect();
    match status {
        StatusCode::NOT_FOUND => Ok(Answer::NotFound),
        StatusCode::CONFLICT => Ok(Answer::TitleTaken),
        StatusCode::UNAUTHORIZED => Err(PortError::SignInRequired(format!("Nodex: {text}"))),
        StatusCode::BAD_REQUEST => Err(PortError::Failed(format!("Nodex refused: {text}"))),
        _ => Err(PortError::Unavailable(format!("Nodex: {status} {text}"))),
    }
}
