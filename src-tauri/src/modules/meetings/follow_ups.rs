//! RF-45, from the meeting to action: the user's own action items of a summary become Inbox cards, each accepted,
//! edited or rejected. A note goes to Nodex and a payment to HomeFund as ordinary commands; a reminder stays in
//! Nexus and is notified on its date. Others' items stay only in the summary.

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use uuid::Uuid;

use super::model::{ActionKind, Extraction};
use crate::core::command::Command;
use crate::i18n::text;
use crate::modules::{homefund, nodex};
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{Notification, PortError};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    #[default]
    Pending,
    Accepted,
    Rejected,
    /// An accepted reminder already notified.
    Reminded,
}

/// One card. Its id comes from the meeting and the item's place, and is also the id of the command it sends, so
/// Accept twice (or Accept after Edit) is one command.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FollowUp {
    pub id: Uuid,
    pub meeting_id: Uuid,
    pub meeting_title: String,
    pub kind: ActionKind,
    pub statement: String,
    /// `YYYY-MM-DD`.
    pub due_date: Option<String>,
    pub amount_cents: u64,
    pub state: State,
}

/// The user's items of a new summary, in its order.
pub fn of(meeting: Uuid, extraction: &Extraction) -> Vec<FollowUp> {
    let title = extraction.title.clone().unwrap_or_default();
    extraction
        .actions
        .iter()
        .enumerate()
        .filter(|(_, action)| action.mine)
        .map(|(ordinal, action)| FollowUp {
            id: Uuid::new_v5(&meeting, &(ordinal as u32).to_be_bytes()),
            meeting_id: meeting,
            meeting_title: title.clone(),
            kind: action.kind,
            statement: action.statement.clone(),
            due_date: action.due_date.clone(),
            amount_cents: action.amount_cents,
            state: State::Pending,
        })
        .collect()
}

/// What Accept sends: a Nodex note or a HomeFund planned payment. A reminder sends nothing. What the item didn't
/// say (a payment's account) is left out, for the card to ask.
pub fn command(follow_up: &FollowUp) -> Option<Command> {
    let due = follow_up.due_date.as_deref();
    let mut command = match follow_up.kind {
        ActionKind::Reminder => return None,
        ActionKind::Note => {
            let when = due.map(|d| format!(" ({d})")).unwrap_or_default();
            let body = format!(
                "- [ ] {}{when}\n\n{}",
                follow_up.statement, follow_up.meeting_title
            );
            Command::new(
                nodex::ID,
                "note",
                json!({ "title": follow_up.statement, "folder": "", "body": body.trim_end() }),
            )
        }
        ActionKind::Payment => {
            let mut payload = Map::new();
            payload.insert("description".into(), follow_up.statement.clone().into());
            if let Some(due) = due {
                payload.insert("dueDate".into(), due.into());
            }
            if follow_up.amount_cents > 0 {
                payload.insert("amountCents".into(), follow_up.amount_cents.into());
            }
            Command::new(homefund::ID, "reminder", Value::Object(payload))
        }
    };
    command.id = follow_up.id;
    Some(command)
}

/// Accepted (once its command, if any, was sent) or rejected. A reminder is accepted only with a date: the one the
/// person set, or the one the meeting said.
pub fn settle(
    store: &dyn MeetingStore,
    id: Uuid,
    accepted: bool,
    due_date: Option<&str>,
) -> Result<(), PortError> {
    let follow_up = store
        .follow_up(id)?
        .ok_or_else(|| PortError::Failed(format!("no follow-up {id}")))?;
    let due = due_date.map(str::trim).filter(|d| !d.is_empty());
    if let Some(due) = due {
        NaiveDate::parse_from_str(due, "%Y-%m-%d")
            .map_err(|_| PortError::Failed(format!("not a date: {due}")))?;
    }
    if accepted
        && follow_up.kind == ActionKind::Reminder
        && due.or(follow_up.due_date.as_deref()).is_none()
    {
        return Err(PortError::Failed("a reminder needs a date".into()));
    }
    let state = if accepted {
        State::Accepted
    } else {
        State::Rejected
    };
    store.settle_follow_up(id, state, due)
}

/// An accepted reminder whose day came.
pub fn reminder(follow_up: &FollowUp) -> Notification {
    Notification {
        title: text("inbox.followUps.reminderTitle"),
        body: follow_up.statement.clone(),
        actions: Vec::new(),
    }
}
