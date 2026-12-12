//! RF-32: the meeting's Nodex note follows the summary it shows. Meeting Transcriber queues the note again
//! when another summary is shown or a new one is made; Nexus edits the note it last sent, replacing its
//! whole body (Nodex's `edit_note`), so a note is never written twice. A meeting whose note was never
//! written gets it now.

use std::path::Path;
use std::sync::{PoisonError, RwLock};

use serde::Serialize;
use serde_json::json;
use uuid::Uuid;

use super::corrections;
use super::manifest::{self, Manifest};
use super::model::Detail;
use super::note;
use super::sync::{self, NoteSent, SentNote};
use crate::core::command::Command;
use crate::core::outbox::{CommandStatus, HistoryEntry, Outbox};
use crate::core::registry::ModuleRegistry;
use crate::modules::nodex;
use crate::ports::PortError;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;

pub struct NotePorts<'a> {
    pub store: &'a dyn MeetingStore,
    /// The corrections, applied to the note as the meeting shows them (R4-11).
    pub library: &'a dyn MeetingLibrary,
    pub registry: &'a RwLock<ModuleRegistry>,
    pub outbox: &'a Outbox,
    /// The outbox history: where the note's last body is.
    pub sent: &'a [HistoryEntry],
}

/// How the note went.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Renoted {
    /// Nodex has the note as the meeting shows it now.
    Replaced,
    /// Nodex refused the edit (the note was changed or moved there): it keeps the earlier summary.
    Kept,
    /// No note: Nexus's privacy check for Nodex refused it.
    Refused,
    /// Nodex didn't answer: the note waits for it in the background (`note_wait`, R4-02).
    Waiting,
    /// "Sync to Nodex" is off: Nodex keeps what it had.
    Off,
    /// RF-65: the note is in Nodex's trash or gone from Nodex: nothing is written, and nothing waits.
    Removed,
}

/// `root` is the meetings folder. `Unavailable` when Nodex doesn't answer: the summary stays chosen.
pub async fn replace(root: &Path, id: Uuid, ports: &NotePorts<'_>) -> Result<Renoted, PortError> {
    // RF-65: never a write to a note in Nodex's trash or gone from it, and never a new note in its place.
    if ports.store.note_removed(id)?.is_some() {
        ports.store.note_waits(id, false)?;
        return Ok(Renoted::Removed);
    }
    let mut meeting = ports
        .store
        .detail(id)?
        .ok_or_else(|| PortError::Failed(format!("meeting {id} is not in the store")))?;
    corrections::correct_detail(&mut meeting, &ports.library.corrections()?);
    let manifest =
        manifest::read(&root.join(id.to_string())).unwrap_or_else(|_| from_store(&meeting));
    let fresh = note::command(&manifest, &meeting);
    let fresh_body = fresh.payload["body"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    // What Nodex has: kept in the meetings store, else (a note sent before it was kept there) in the history.
    let previous = match ports.store.sent_note(id)? {
        Some(SentNote {
            title,
            note_id,
            body: Some(body),
        }) => Some((title, note_id, body)),
        known => match (last_note(id, ports.sent), known) {
            (Some((title, body)), known) => Some((title, known.and_then(|k| k.note_id), body)),
            (None, None) => None,
            // Nodex has a note whose body is nowhere (its history was deleted): a fresh note would be dropped as a
            // repeat while this said "replaced", so Nodex keeps the earlier summary and the detail says so.
            (None, Some(_)) => {
                log::warn!("meeting {id}: its note's text is no longer known, so it isn't edited");
                return Ok(Renoted::Kept);
            }
        },
    };
    let command = match &previous {
        Some((_, _, body)) if *body == fresh_body => return Ok(Renoted::Replaced),
        // R4-10: to the note Nodex gave this meeting, never one found by a title another meeting may share.
        Some((title, note_id, body)) => {
            let mut edit = Command::new(
                nodex::ID,
                "edit",
                json!({
                    "note": note_id.as_deref().unwrap_or(title),
                    "passage": body,
                    "replacement": fresh_body.as_str(),
                }),
            );
            edit.id = edit_id(id, body, &fresh_body, ports.sent);
            edit
        }
        None => {
            let mut fresh = fresh;
            note::unique(&mut fresh, meeting.listed.started_at_ms, |title| {
                ports.store.note_title_taken(id, title)
            })?;
            fresh
        }
    };
    // Only an id answers whether the note is in Nodex's trash or gone (shelf RC-105); a title never does.
    let by_id = matches!(previous, Some((_, Some(_), _)));
    // The title the note has in Nodex: an edit keeps the old one.
    let title = match previous {
        Some((title, _, _)) => title,
        None => command.payload["title"]
            .as_str()
            .unwrap_or_default()
            .to_owned(),
    };
    let checked = ports
        .registry
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .card(command.clone().into())
        .is_ok();
    if !checked {
        log::warn!("meeting {id}: Nodex refused its new note");
        return Ok(Renoted::Refused);
    }
    let (answer, error) = match ports.outbox.confirm_answer(&command).await {
        Err(unavailable @ PortError::Unavailable(_)) => return Err(unavailable),
        Err(e) => {
            // RF-65: trashed or purged in Nodex (from its website too): the meeting says so and stops writing it.
            if let Some(removed) = sync::removed_by(&e).filter(|_| by_id) {
                log::info!("meeting {id}: its note is {removed:?} in Nodex, so it isn't edited");
                ports.store.set_note_removed(id, Some(removed))?;
                ports.store.note_waits(id, false)?;
                return Ok(Renoted::Removed);
            }
            (None, Some(e.to_string()))
        }
        Ok(answer) => (answer, None),
    };
    let sent = NoteSent {
        title: &title,
        note_id: answer.as_ref().and_then(|a| a["id"].as_str()),
        body: Some(&fresh_body),
        error: error.as_deref(),
    };
    if let Err(e) = ports.store.note_sent(id, &sent) {
        log::warn!("meeting {id}: its note's state not saved: {e}");
    }
    Ok(if error.is_some() {
        Renoted::Kept
    } else {
        Renoted::Replaced
    })
}

/// RF-39: a background retry of the same edit keeps its id, so an edit Nodex applied while its answer was lost is
/// answered as done instead of refused for a passage it no longer has. The count of notes already sent makes an
/// edit back to an earlier text (A → B → A → B) a new command.
fn edit_id(id: Uuid, passage: &str, replacement: &str, sent: &[HistoryEntry]) -> Uuid {
    let marker = format!("meeting_id: {id}");
    let done = sent
        .iter()
        .filter(|e| e.command.module == nodex::ID && e.status == CommandStatus::Sent)
        .filter(|e| e.command.payload.to_string().contains(&marker))
        .count();
    let name = format!("{done}\n{passage}\n{replacement}");
    Uuid::new_v5(&id, name.as_bytes())
}

/// The newest note sent for the meeting (the first one, or an edit of it): its title and body. Each body
/// carries the meeting's id (`note::command`).
fn last_note(id: Uuid, sent: &[HistoryEntry]) -> Option<(String, String)> {
    let marker = format!("meeting_id: {id}");
    sent.iter()
        .filter(|e| e.command.module == nodex::ID && e.status == CommandStatus::Sent)
        .filter_map(|e| {
            let field = |name: &str| e.command.payload[name].as_str().map(str::to_string);
            let (title, body) = match e.command.action.as_str() {
                "note" => (field("title")?, field("body")?),
                "edit" => (field("note")?, field("replacement")?),
                _ => return None,
            };
            body.contains(&marker).then_some((e.saved_at, title, body))
        })
        .max_by_key(|(at, _, _)| *at)
        .map(|(_, title, body)| (title, body))
}

/// A meeting moved over from Meeting Transcriber has no folder: its note is made from its row.
fn from_store(meeting: &Detail) -> Manifest {
    let listed = &meeting.listed;
    Manifest {
        id: listed.id,
        app: manifest::app_of(&listed.context),
        title: String::new(),
        process_id: 0,
        started_at_ms: listed.started_at_ms,
        ended_at_ms: listed
            .duration_ms
            .map(|d| listed.started_at_ms.saturating_add(d)),
        server: None,
        language: Some(listed.language.clone()),
        paused_ms: 0,
        pauses: Vec::new(),
        test: false,
    }
}
