//! Settings › Meetings › Nodex, as Meeting Transcriber's: each meeting's note and its state in Nodex
//! (`nodex_notes`), and sending one again, or for the first time for a past meeting (RF-32). A first note
//! goes through the outbox with the meeting's id; a note Nodex already has is edited to the meeting as it
//! shows now (`renote`), so a resend never writes it twice and a corrected meeting still reaches Nodex.

use std::path::Path;

use serde::Serialize;
use uuid::Uuid;

use super::corrections::{self, Correction};
use super::manifest::{self, Manifest};
use super::model::Detail;
use super::note;
use super::processing::{self, Ports};
use super::renote::{self, NotePorts};
use crate::core::outbox::HistoryEntry;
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

/// What Nodex answered for a meeting's note (`MeetingStore::note_sent`).
#[derive(Debug, Clone, Copy)]
pub struct NoteSent<'a> {
    /// The title the note has in Nodex.
    pub title: &'a str,
    /// The id Nodex gave the note when it wrote it; `None` on an edit or when Nodex answered none.
    pub note_id: Option<&'a str>,
    /// What Nodex now has, when it took it.
    pub body: Option<&'a str>,
    /// Why Nodex refused it.
    pub error: Option<&'a str>,
}

/// The note Nodex has for a meeting.
#[derive(Debug, Clone, PartialEq)]
pub struct SentNote {
    pub title: String,
    /// Edits go to this id when Nodex gave one; else to the title, which is the meeting's alone (R4-10).
    pub note_id: Option<String>,
    /// `None`: sent before Nexus kept it.
    pub body: Option<String>,
}

/// Sends the summarised meeting's note, with its corrections. A meeting from Meeting Transcriber has no
/// recording folder: its app and title come from its row. `sent`: the outbox history, where an older
/// note's body may be.
pub async fn resend(
    id: Uuid,
    root: &Path,
    ports: &Ports<'_>,
    all: &[Correction],
    sent: &[HistoryEntry],
) -> Result<(), PortError> {
    let mut meeting = ports
        .store
        .detail(id)?
        .filter(|m| m.summary.is_some())
        .ok_or_else(|| PortError::Failed(format!("meeting {id} has no summary to send")))?;
    if ports.store.sent_note(id)?.is_some() {
        let note = NotePorts {
            store: ports.store,
            library: ports.library,
            registry: ports.registry,
            outbox: ports.outbox,
            sent,
        };
        return renote::replace(root, id, &note).await.map(|_| ());
    }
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
        pauses: Vec::new(),
        test: false,
    }
}
