//! The fake Nodex's notes and «Papelera» (RF-65, shelf RC-08 and RC-105): the notes `write_note` made this run, the
//! REST doors that move one to the trash and back (`POST /nodex/api/notas/{id}/papelera` and `/restaurar`, as shelf's
//! `trash-reply.ts`), and the refusals `read_note` and `edit_note` answer for a note in the trash or gone (shelf's
//! `missingNote`). The fixture's own note stays the fixture's.

use std::collections::BTreeMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::header::{AUTHORIZATION, CACHE_CONTROL};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use chrono::{SecondsFormat, Utc};
use serde_json::{Value, json};
use uuid::Uuid;

use super::{FIXTURES, Fakes};
use crate::adapters::mcp::FAKE_TOKEN;

/// A note the fake Nodex wrote this run, by its id.
pub(super) type Notes = BTreeMap<String, Note>;

pub(super) struct Note {
    title: String,
    body: String,
    /// When it went to the trash; `None` while it is live.
    trashed_at: Option<String>,
}

/// The fake Nodex's answer for `write_note`, and for `read_note` or `edit_note` on a note it wrote or an id it doesn't
/// have; `None` leaves the call to the fixture. `Err` is a refusal's body.
pub(super) fn answer(
    fakes: &Fakes,
    tool: &str,
    arguments: &Value,
    canned: &Value,
) -> Option<Result<Value, Value>> {
    let mut state = fakes.0.lock().unwrap();
    let notes = &mut state.notes;
    if tool == "write_note" {
        let id = Uuid::new_v4().to_string();
        let title = arguments["title"].as_str().unwrap_or_default().to_string();
        let body = arguments["body"].as_str().unwrap_or_default().to_string();
        let mut answer = canned.clone();
        answer["id"] = json!(id);
        answer["title"] = json!(title);
        notes.insert(
            id,
            Note {
                title,
                body,
                trashed_at: None,
            },
        );
        return Some(Ok(answer));
    }
    if tool != "read_note" && tool != "edit_note" {
        return None;
    }
    let reference = arguments["note"].as_str().unwrap_or_default();
    let Some(id) = find(notes, reference) else {
        // An id Nodex doesn't have: purged, or never there. A title, or the fixture's note, is the fixture's.
        let fixture = FIXTURES["nodex"]["answers"]["read_note"]["id"].as_str();
        let unknown = Uuid::parse_str(reference).is_ok() && fixture != Some(reference);
        return unknown.then(|| Err(not_found()));
    };
    let note = notes.get_mut(&id).expect("found above");
    if let Some(at) = &note.trashed_at {
        return Some(Err(json!({
            "error": FIXTURES["nodex"]["errors"]["trashed"],
            "code": "trashed",
            "id": id,
            "title": note.title,
            "trashedAt": at,
        })));
    }
    if tool == "edit_note" {
        let passage = arguments["passage"].as_str().unwrap_or_default();
        let replacement = arguments["replacement"].as_str().unwrap_or_default();
        note.body = note.body.replacen(passage, replacement, 1);
    }
    let mut answer = canned.clone();
    answer["id"] = json!(id);
    answer["title"] = json!(note.title);
    if tool == "read_note" {
        answer["body"] = json!(note.body);
    }
    Some(Ok(answer))
}

/// shelf's `missingNote` for any miss that isn't a note in the trash.
pub(super) fn not_found() -> Value {
    json!({ "error": FIXTURES["nodex"]["errors"]["notFound"], "code": "notFound" })
}

/// A note by its id (any case), or a live one by its title: a trashed note's title is free (RC-08).
fn find(notes: &Notes, reference: &str) -> Option<String> {
    let id = reference.to_lowercase();
    if notes.contains_key(&id) {
        return Some(id);
    }
    let live = notes
        .iter()
        .find(|(_, n)| n.trashed_at.is_none() && n.title == reference);
    live.map(|(id, _)| id.clone())
}

pub(super) async fn trash(
    State(fakes): State<Arc<Fakes>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    door(&fakes, &headers, &id, true)
}

pub(super) async fn restore(
    State(fakes): State<Arc<Fakes>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    door(&fakes, &headers, &id, false)
}

fn door(fakes: &Fakes, headers: &HeaderMap, id: &str, trash: bool) -> Response {
    let (status, body) = reply(fakes, headers, id, trash);
    (status, [(CACHE_CONTROL, "no-store")], Json(body)).into_response()
}

/// shelf's `doorCaller` (only the session's token, here the fakes'), `badId`, `trashReply` and `restoreReply`.
fn reply(fakes: &Fakes, headers: &HeaderMap, id: &str, trash: bool) -> (StatusCode, Value) {
    let bearer = headers.get(AUTHORIZATION).and_then(|h| h.to_str().ok());
    if bearer != Some(format!("Bearer {FAKE_TOKEN}").as_str()) {
        return (StatusCode::UNAUTHORIZED, json!({ "error": "token" }));
    }
    let Ok(key) = Uuid::parse_str(id) else {
        return (StatusCode::BAD_REQUEST, json!({ "error": "id" }));
    };
    let key = key.to_string();
    let mut state = fakes.0.lock().unwrap();
    let notes = &mut state.notes;
    let Some(note) = notes.get(&key) else {
        return (StatusCode::NOT_FOUND, json!({ "error": "note_not_found" }));
    };
    let title = note.title.clone();
    let trashed = note.trashed_at.is_some();
    if trash {
        if !trashed {
            let now = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
            notes.get_mut(&key).expect("found above").trashed_at = Some(now);
        }
        let body = json!({ "status": "trashed", "id": id, "title": title, "already": trashed });
        return (StatusCode::OK, body);
    }
    // A note already live answers restored with no change; a trashed one's title may have been taken meanwhile.
    let taken = notes
        .iter()
        .find(|(other, n)| **other != key && n.trashed_at.is_none() && n.title == title);
    if let Some((other, _)) = taken.filter(|_| trashed) {
        return (
            StatusCode::CONFLICT,
            json!({ "error": "title_taken", "otherId": other }),
        );
    }
    notes.get_mut(&key).expect("found above").trashed_at = None;
    (
        StatusCode::OK,
        json!({ "status": "restored", "id": id, "title": title }),
    )
}

impl Fakes {
    /// As the person does on Nodex's website: a note the fake wrote this run, by its id or title, to the trash
    /// (`trashed`), back from it (`restored`) or deleted for good (`deleted`). Answers its id.
    pub fn nodex_note(&self, reference: &str, to: &str) -> Result<String, String> {
        let mut state = self.0.lock().unwrap();
        let notes = &mut state.notes;
        let id = find(notes, reference)
            .or_else(|| {
                let trashed = notes.iter().find(|(_, n)| n.title == reference);
                trashed.map(|(id, _)| id.clone())
            })
            .ok_or_else(|| format!("the fake Nodex wrote no note {reference:?} in this run"))?;
        match to {
            "trashed" => {
                let note = notes.get_mut(&id).expect("found above");
                let now = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
                note.trashed_at.get_or_insert(now);
            }
            "restored" => notes.get_mut(&id).expect("found above").trashed_at = None,
            "deleted" => {
                notes.remove(&id);
            }
            _ => return Err(format!("no state {to:?}: trashed, restored or deleted")),
        }
        Ok(id)
    }
}

/// A new scenario's notes are all live.
pub(super) fn all_live(notes: &mut Notes) {
    notes.values_mut().for_each(|n| n.trashed_at = None);
}
