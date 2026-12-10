//! Meeting Transcriber's corrections view, opened from a meeting's Corrections card (R5-10): the corrections that
//! reach the meeting, its possible mistakes, and how a word came out written across the meetings.

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::modules::meetings::corrections::{self, Correction};
use crate::modules::meetings::mistakes::{self, Form, Suspect};
use crate::ports::PortError;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;

#[derive(Serialize)]
pub struct WordReview {
    /// MT's "already fixed": the corrections that reach this meeting.
    fixed: Vec<Correction>,
    /// MT's "Possible mistakes".
    suspects: Vec<Suspect>,
}

/// Every meeting's turns, as said (corrections not applied), with the meeting they belong to.
fn all_turns(store: &dyn MeetingStore) -> Result<Vec<(Uuid, String)>, PortError> {
    let mut turns = Vec::new();
    for listed in store.list()? {
        turns.extend(
            store
                .turns(listed.id)?
                .into_iter()
                .map(|t| (listed.id, t.text)),
        );
    }
    Ok(turns)
}

/// A correction seen in the meeting's turns, and how often: a row of MT's Corrections card.
#[derive(Serialize)]
pub struct Seen {
    wrong: String,
    right: String,
    times: usize,
}

/// MT's Corrections card on the meeting: the corrections its transcript shows, most seen first.
#[tauri::command]
pub async fn meeting_corrections_seen(
    store: State<'_, Arc<dyn MeetingStore>>,
    library: State<'_, Arc<dyn MeetingLibrary>>,
    id: Uuid,
) -> Result<Vec<Seen>, PortError> {
    let meeting = store
        .detail(id)?
        .ok_or_else(|| PortError::Failed(format!("meeting {id} is not in the store")))?;
    let reach = corrections::for_meeting(&library.corrections()?, id, &meeting.listed.labels);
    let turns = store.turns(id)?;
    let mut seen: Vec<Seen> = reach
        .into_iter()
        .map(|c| Seen {
            times: turns.iter().map(|t| corrections::times(&t.text, &c)).sum(),
            wrong: c.wrong,
            right: c.right,
        })
        .filter(|s| s.times > 0)
        .collect();
    seen.sort_by(|a, b| b.times.cmp(&a.times).then(a.wrong.cmp(&b.wrong)));
    Ok(seen)
}

#[tauri::command]
pub async fn meeting_word_review(
    store: State<'_, Arc<dyn MeetingStore>>,
    library: State<'_, Arc<dyn MeetingLibrary>>,
    id: Uuid,
) -> Result<WordReview, PortError> {
    let meeting = store
        .detail(id)?
        .ok_or_else(|| PortError::Failed(format!("meeting {id} is not in the store")))?;
    let all = library.corrections()?;
    let wrongs: Vec<String> = all.iter().map(|c| c.wrong.clone()).collect();
    let turns = all_turns(store.inner().as_ref())?;
    Ok(WordReview {
        fixed: corrections::for_meeting(&all, id, &meeting.listed.labels),
        suspects: mistakes::suspects(id, &turns, &wrongs),
    })
}

/// How `typed` came out written in every meeting, most alike first.
#[tauri::command]
pub async fn meeting_word_forms(
    store: State<'_, Arc<dyn MeetingStore>>,
    typed: String,
) -> Result<Vec<Form>, PortError> {
    Ok(mistakes::forms_like(
        &typed,
        &all_turns(store.inner().as_ref())?,
    ))
}
