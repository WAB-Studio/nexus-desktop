//! Settings › Meetings › Nodex, as Meeting Transcriber's: each meeting's note and its state in Nodex
//! (`nodex_notes`), and sending one again, or for the first time for a past meeting (RF-32). The note
//! goes through the outbox with the meeting's id, so a resend never writes it twice.

use std::path::Path;

use serde::Serialize;
use uuid::Uuid;

use super::corrections::{self, Correction};
use super::manifest::{self, Manifest};
use super::model::Detail;
use super::note;
use super::processing::{self, Ports};
use crate::ports::PortError;

/// One row of `nodex_notes`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NoteState {
    pub id: Uuid,
    pub title: Option<String>,
    pub synced_at_ms: Option<u64>,
    /// Why Nodex refused it the last time.
    pub last_error: Option<String>,
    pub tries: u32,
}

/// Sends the summarised meeting's note, with its corrections. A meeting from Meeting Transcriber has no
/// recording folder: its app and title come from its row.
pub async fn resend(
    id: Uuid,
    root: &Path,
    ports: &Ports<'_>,
    all: &[Correction],
) -> Result<(), PortError> {
    let mut meeting = ports
        .store
        .detail(id)?
        .filter(|m| m.summary.is_some())
        .ok_or_else(|| PortError::Failed(format!("meeting {id} has no summary to send")))?;
    corrections::correct_detail(&mut meeting, all);
    let manifest =
        manifest::read(&root.join(id.to_string())).unwrap_or_else(|_| stand_in(&meeting));
    processing::send(id, note::command(&manifest, &meeting), ports).await
}

fn stand_in(meeting: &Detail) -> Manifest {
    let listed = &meeting.listed;
    Manifest {
        id: listed.id,
        app: manifest::app_of(&listed.context),
        title: listed.context.clone(),
        process_id: 0,
        started_at_ms: listed.started_at_ms,
        ended_at_ms: listed.duration_ms.map(|d| listed.started_at_ms + d),
        server: None,
        language: Some(listed.language.clone()),
        paused_ms: 0,
        test: false,
    }
}
