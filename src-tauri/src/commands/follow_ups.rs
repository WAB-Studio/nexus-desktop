//! RF-45: the Inbox cards made from the user's action items of each meeting.

use std::sync::Arc;

use tauri::State;
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use crate::core::command::Card;
use crate::modules::meetings::follow_ups::{self, FollowUp};
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

#[tauri::command]
pub fn follow_ups_list(
    store: State<'_, Arc<dyn MeetingStore>>,
) -> Result<Vec<FollowUp>, PortError> {
    store.pending_follow_ups()
}

/// A note's or a payment's card, for Accept (sent with `confirm` when nothing is missing) and Edit.
#[tauri::command]
pub fn follow_up_card(
    registry: State<'_, Registry>,
    store: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
) -> Result<Card, ErrorDto> {
    let command = store
        .follow_up(id)?
        .as_ref()
        .and_then(follow_ups::command)
        .ok_or_else(|| PortError::Failed(format!("follow-up {id} sends nothing")))?;
    Ok(registry.read().unwrap().card(command.into())?)
}

/// After its command was sent, or Reject; a reminder is accepted here with its date.
#[tauri::command]
pub fn follow_up_settle(
    store: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    accepted: bool,
    due_date: Option<String>,
) -> Result<(), PortError> {
    follow_ups::settle(store.inner().as_ref(), id, accepted, due_date.as_deref())
}
