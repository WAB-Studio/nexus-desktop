//! RF-65: a meeting's Nodex note out of Nodex and back. "Remove from Nodex" moves it to Nodex's trash and "Send to Nodex"
//! brings it back (Nodex's REST doors, `nodex_trash`); opening a meeting checks whether its note is still in Nodex.
//! "Send to Nodex" for a note gone from Nodex is `send_meeting_note`. Clicks, not sync: they work with "Sync to Nodex" off.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde_json::json;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::adapters::nodex_trash::{self, Answer, Door};
use crate::adapters::session::Session;
use crate::commands::meeting_detail::gate;
use crate::modules::meetings::note_wait;
use crate::modules::meetings::renote::Renoted;
use crate::modules::meetings::sync::{self, Removed};
use crate::modules::nodex;
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

/// Opening a meeting asks Nodex about its note at most this often.
const CHECK_EVERY: Duration = Duration::from_secs(5 * 60);

/// The meeting's note goes to Nodex's trash, where it can be restored; the meeting keeps it, marked, and nothing
/// writes it again by itself. A note Nodex no longer has is marked gone.
#[tauri::command]
pub async fn remove_meeting_note(app: AppHandle, id: Uuid) -> Result<(), PortError> {
    let removed = async {
        let _gate = gate(&app, id).await?;
        let store = app.state::<Arc<dyn MeetingStore>>();
        let session = app.state::<Session>();
        let note_id = known_id(store.inner().as_ref(), session.inner(), id).await?;
        let removed = match nodex_trash::send(session.inner(), &note_id, Door::Trash).await? {
            Answer::Done => Removed::Trashed,
            Answer::NotFound => Removed::Gone,
            Answer::TitleTaken => return Err(PortError::Failed("Nodex: 409 on a trash".into())),
        };
        store.set_note_removed(id, Some(removed))?;
        store.note_waits(id, false)
    };
    removed
        .await
        .inspect_err(|e| log::warn!("meeting {id}: its note not removed from Nodex: {e}"))
}

/// The note comes back from Nodex's trash under its title, then follows the summary shown now, as after a summary
/// change (with "Sync to Nodex" off it keeps the text it had). `title_taken` when another note took the title.
#[tauri::command]
pub async fn restore_meeting_note(app: AppHandle, id: Uuid) -> Result<Renoted, PortError> {
    let restored = async {
        let _gate = gate(&app, id).await?;
        let store = app.state::<Arc<dyn MeetingStore>>();
        let session = app.state::<Session>();
        let note_id = known_id(store.inner().as_ref(), session.inner(), id).await?;
        match nodex_trash::send(session.inner(), &note_id, Door::Restore).await? {
            Answer::Done => store.set_note_removed(id, None)?,
            Answer::NotFound => {
                store.set_note_removed(id, Some(Removed::Gone))?;
                return Ok(Renoted::Removed);
            }
            Answer::TitleTaken => {
                return Err(PortError::Refused {
                    code: "title_taken",
                    detail: format!("meeting {id}: another Nodex note has its note's title"),
                });
            }
        }
        note_wait::follow(&app, id).await
    };
    restored
        .await
        .inspect_err(|e| log::warn!("meeting {id}: its note not restored in Nodex: {e}"))
}

/// On opening a meeting: whether its note is in Nodex, in its trash or gone (shelf RC-105's `read_note` refusals), so a
/// note trashed or purged on Nodex's website shows here. At most every 5 minutes per meeting; Nodex not answering
/// changes nothing. `true` when the state changed.
#[tauri::command]
pub async fn check_meeting_note(app: AppHandle, id: Uuid) -> Result<bool, PortError> {
    {
        let mut checked = checked();
        if checked
            .get(&id)
            .is_some_and(|at| at.elapsed() < CHECK_EVERY)
        {
            return Ok(false);
        }
        checked.insert(id, Instant::now());
    }
    // During a test run Nodex is the fake: a real meeting's note would look gone.
    let Ok(_gate) = gate(&app, id).await else {
        return Ok(false);
    };
    let store = app.state::<Arc<dyn MeetingStore>>();
    let session = app.state::<Session>();
    let Ok(note_id) = known_id(store.inner().as_ref(), session.inner(), id).await else {
        return Ok(false);
    };
    let now = match read(session.inner(), &note_id).await {
        Ok(_) => None,
        Err(e) => match sync::removed_by(&e) {
            Some(removed) => Some(removed),
            None => return Ok(false),
        },
    };
    if store.note_removed(id)?.map(|(removed, _)| removed) == now {
        return Ok(false);
    }
    store.set_note_removed(id, now)?;
    if now.is_some() {
        store.note_waits(id, false)?;
    }
    Ok(true)
}

/// The id Nodex gave the meeting's note. A note sent before Nexus kept ids is found once by its title (the meeting's
/// alone, R4-10) and kept only when it holds this meeting's id.
async fn known_id(
    store: &dyn MeetingStore,
    session: &Session,
    id: Uuid,
) -> Result<String, PortError> {
    let note = store
        .sent_note(id)?
        .ok_or_else(|| PortError::Failed(format!("meeting {id} has no Nodex note")))?;
    if let Some(note_id) = note.note_id {
        return Ok(note_id);
    }
    let unknown = || PortError::Failed(format!("meeting {id}: its Nodex note's id is unknown"));
    if note.title.is_empty() {
        return Err(unknown());
    }
    let found = match read(session, &note.title).await {
        Ok(found) => found,
        Err(PortError::Failed(_)) => return Err(unknown()),
        Err(e) => return Err(e),
    };
    let marker = format!("meeting_id: {id}");
    let ours = found["body"]
        .as_str()
        .is_some_and(|body| body.contains(&marker));
    let note_id = found["id"]
        .as_str()
        .filter(|_| ours)
        .ok_or_else(unknown)?
        .to_owned();
    store.note_found(id, &note_id)?;
    Ok(note_id)
}

async fn read(session: &Session, note: &str) -> Result<serde_json::Value, PortError> {
    session
        .mcp
        .call(nodex::ID, "read_note", json!({ "note": note }), None)
        .await
}

/// When each meeting's note was last checked.
fn checked() -> MutexGuard<'static, HashMap<Uuid, Instant>> {
    static CHECKED: LazyLock<Mutex<HashMap<Uuid, Instant>>> = LazyLock::new(Default::default);
    CHECKED.lock().unwrap_or_else(PoisonError::into_inner)
}
