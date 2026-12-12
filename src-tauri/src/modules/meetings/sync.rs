//! Meetings settings › Summaries › Nodex, as Meeting Transcriber's: each meeting's note and its state in Nodex
//! (`nodex_notes`), and sending one again, or for the first time for a past meeting (RF-32). A first note
//! goes through the outbox with the meeting's id; a note Nodex already has is edited to the meeting as it
//! shows now (`renote`), so a resend never writes it twice and a corrected meeting still reaches Nodex.

use std::path::Path;

use serde::Serialize;
use serde_json::Value;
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
    pub removed: Option<Removed>,
}

/// RF-65: a meeting's note that is no longer in Nodex. The meeting keeps its link (`nodex_notes`), and nothing writes
/// the note again by itself: only "Send to Nodex" (a restore when trashed, a new note when gone).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Removed {
    /// In Nodex's «Papelera», moved there from Nexus or from Nodex.
    Trashed,
    /// Purged from the trash, or an id Nodex no longer knows.
    Gone,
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

/// RF-65 (shelf RC-105): Nodex's refusal for a note it can't open by its id: `trashed` for one in its trash, `notFound`
/// for one purged or never there. The refusal's first block is its JSON.
pub fn removed_by(error: &PortError) -> Option<Removed> {
    let PortError::Failed(text) = error else {
        return None;
    };
    let refusal: Value = serde_json::from_str(text.lines().next()?).ok()?;
    match refusal["code"].as_str()? {
        "trashed" => Some(Removed::Trashed),
        "notFound" => Some(Removed::Gone),
        _ => None,
    }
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
    // RF-65: a note in Nodex's trash, or gone from it, is never written from here: "Send to Nodex" only.
    if let Some((removed, _)) = ports.store.note_removed(id)? {
        return Err(PortError::Failed(format!(
            "meeting {id}: its note is {removed:?} in Nodex"
        )));
    }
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
    processing::send(id, note::command(&manifest, &meeting), ports)
        .await
        .map(drop)
}

/// RF-65: "Send to Nodex" on a meeting whose note is gone from Nodex: a new note through the usual send, under a command
/// id of its own (the meeting's went to the first note), the same on a retry while the note stays gone. Only this click
/// writes it; once Nodex has it, the meeting's note is in Nodex again.
pub async fn send_again(
    id: Uuid,
    root: &Path,
    ports: &Ports<'_>,
    all: &[Correction],
) -> Result<(), PortError> {
    let Some((Removed::Gone, since)) = ports.store.note_removed(id)? else {
        return Err(PortError::Failed(format!(
            "meeting {id}: its note isn't gone from Nodex"
        )));
    };
    let mut meeting = ports
        .store
        .detail(id)?
        .filter(|m| m.summary.is_some())
        .ok_or_else(|| PortError::Failed(format!("meeting {id} has no summary to send")))?;
    corrections::correct_detail(&mut meeting, all);
    let manifest =
        manifest::read(&root.join(id.to_string())).unwrap_or_else(|_| stand_in(&meeting));
    let mut command = note::command(&manifest, &meeting);
    command.id = Uuid::new_v5(&id, format!("again {since}").as_bytes());
    if processing::send(id, command, ports).await? {
        ports.store.set_note_removed(id, None)?;
    }
    Ok(())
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
