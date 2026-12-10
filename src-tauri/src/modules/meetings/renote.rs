//! RF-32: the meeting's Nodex note follows the summary it shows. Meeting Transcriber queues the note again
//! when another summary is shown or a new one is made; Nexus edits the note it last sent, replacing its
//! whole body (Nodex's `edit_note`), so a note is never written twice. A meeting whose note was never
//! written gets it now.

use std::path::Path;
use std::sync::{PoisonError, RwLock};

use serde::Serialize;
use serde_json::json;
use uuid::Uuid;

use super::manifest::{self, Manifest};
use super::model::Detail;
use super::note;
use crate::core::command::Command;
use crate::core::outbox::{CommandStatus, HistoryEntry, Outbox};
use crate::core::registry::ModuleRegistry;
use crate::modules::nodex;
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

pub struct NotePorts<'a> {
    pub store: &'a dyn MeetingStore,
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
}

/// `root` is the meetings folder. `Unavailable` when Nodex doesn't answer: the summary stays chosen.
pub async fn replace(root: &Path, id: Uuid, ports: &NotePorts<'_>) -> Result<Renoted, PortError> {
    let meeting = ports
        .store
        .detail(id)?
        .ok_or_else(|| PortError::Failed(format!("meeting {id} is not in the store")))?;
    let manifest =
        manifest::read(&root.join(id.to_string())).unwrap_or_else(|_| from_store(&meeting));
    let fresh = note::command(&manifest, &meeting);
    let fresh_body = fresh.payload["body"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    // What Nodex has: kept in the meetings store, else (a note sent before it was kept there) in the history.
    let previous = match ports.store.sent_note(id)? {
        Some((title, Some(body))) => Some((title, body)),
        known => match (last_note(id, ports.sent), known) {
            (Some(note), _) => Some(note),
            (None, None) => None,
            // Nodex has a note whose body is nowhere (its history was deleted): a fresh note would be dropped as a
            // repeat while this said "replaced", so Nodex keeps the earlier summary and the detail says so.
            (None, Some(_)) => {
                log::warn!("meeting {id}: its note's text is no longer known, so it isn't edited");
                return Ok(Renoted::Kept);
            }
        },
    };
    // The title the note has in Nodex: an edit keeps the old one.
    let title = match &previous {
        Some((title, _)) => title.clone(),
        None => fresh.payload["title"]
            .as_str()
            .unwrap_or_default()
            .to_owned(),
    };
    let command = match previous {
        Some((title, body)) => {
            if body == fresh.payload["body"].as_str().unwrap_or_default() {
                return Ok(Renoted::Replaced);
            }
            Command::new(
                nodex::ID,
                "edit",
                json!({ "note": title, "passage": body, "replacement": fresh.payload["body"] }),
            )
        }
        None => fresh,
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
    let error = match ports.outbox.confirm(&command).await {
        Err(unavailable @ PortError::Unavailable(_)) => return Err(unavailable),
        Err(e) => Some(e.to_string()),
        Ok(()) => None,
    };
    if let Err(e) = ports
        .store
        .note_sent(id, &title, Some(&fresh_body), error.as_deref())
    {
        log::warn!("meeting {id}: its note's state not saved: {e}");
    }
    Ok(if error.is_some() {
        Renoted::Kept
    } else {
        Renoted::Replaced
    })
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
        test: false,
    }
}
