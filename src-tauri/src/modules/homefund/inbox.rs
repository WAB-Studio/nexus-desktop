//! HomeFund's Inbox (RF-12, RF-15): bank messages parked as proposals until the person accepts, edits or rejects
//! them. Every decision is a `homefund` command through the outbox.

use serde::Serialize;
use serde_json::{Map, Value, json};
use uuid::Uuid;

use super::ID;
use crate::adapters::supabase::realtime::Subscription;
use crate::core::command::Command;
use crate::i18n::text;
use crate::ports::{Notification, NotificationAction};

/// New pending deliveries; one a silenced shape rejects on arrival never reaches Nexus.
pub const SUBSCRIPTION: Subscription = Subscription {
    schema: "finances",
    table: "ingest_deliveries",
    filter: "status=eq.pending",
};

const ACCEPT: &str = "inbox.accept:";
const EDIT: &str = "inbox.edit:";
const REJECT: &str = "inbox.reject:";

/// What a new delivery says before the Inbox list is read: enough to notify it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Delivery {
    pub id: Uuid,
    pub raw_text: String,
    pub description: Option<String>,
}

impl Delivery {
    /// From the row Realtime hands over (`finances.ingest_deliveries`, snake_case columns).
    pub fn from_record(record: &Value) -> Option<Self> {
        Some(Self {
            id: record["id"].as_str()?.parse().ok()?,
            raw_text: record["raw_text"].as_str()?.to_string(),
            description: record["proposed_description"].as_str().map(str::to_string),
        })
    }

    pub fn notification(&self) -> Notification {
        let action = |prefix: &str, label: &str| NotificationAction {
            id: format!("{prefix}{}", self.id),
            label: text(label),
        };
        Notification {
            kind: "homefund.inbox".into(),
            title: self
                .description
                .clone()
                .unwrap_or_else(|| text("inbox.toast.title")),
            body: self.raw_text.clone(),
            actions: vec![
                action(ACCEPT, "inbox.accept"),
                action(EDIT, "inbox.edit"),
                action(REJECT, "inbox.reject"),
            ],
        }
    }
}

/// A notification button pressed for a delivery.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Choice {
    Accept(Uuid),
    Edit(Uuid),
    Reject(Uuid),
}

impl Choice {
    /// `None` for another feature's notification.
    pub fn parse(action: &str) -> Option<Self> {
        let id = |prefix| action.strip_prefix(prefix)?.parse().ok();
        id(ACCEPT)
            .map(Self::Accept)
            .or_else(|| id(EDIT).map(Self::Edit))
            .or_else(|| id(REJECT).map(Self::Reject))
    }
}

/// Accepts the proposal as it is. The id comes from the delivery, so a second Accept (the toast and the view)
/// is the same command and the outbox sends it once.
pub fn accept(delivery: Uuid) -> Command {
    decision(delivery, "accept_delivery")
}

pub fn reject(delivery: Uuid) -> Command {
    decision(delivery, "reject_delivery")
}

fn decision(delivery: Uuid, action: &str) -> Command {
    Command {
        id: Uuid::new_v5(&delivery, action.as_bytes()),
        module: ID.into(),
        action: action.into(),
        payload: json!({ "id": delivery }),
    }
}

/// Edit: a `list_inbox` item as an `accept_delivery` card, with the same id as a quick Accept of that delivery: an
/// accepted delivery is never sent twice, and a quick Accept that failed for a missing field is replaced by the
/// corrected one (the outbox only keeps an unsent command's new payload).
pub fn edit(item: &Value) -> Command {
    let proposal = &item["proposal"];
    let transfer = proposal["kind"] == "transfer";
    let account = if transfer {
        "fromAccountId"
    } else {
        "accountId"
    };
    let fields = [
        ("id", &item["id"]),
        ("kind", &proposal["kind"]),
        ("amountCents", &proposal["amountCents"]),
        (account, &proposal["accountId"]),
        ("toAccountId", &proposal["toAccountId"]),
        ("categoryId", &proposal["categoryId"]),
        ("description", &proposal["description"]),
        ("date", &proposal["date"]),
    ];
    let payload: Map<String, Value> = fields
        .into_iter()
        .filter(|(_, value)| !value.is_null())
        .map(|(name, value)| (name.to_string(), value.clone()))
        .collect();
    let mut command = Command::new(ID, "accept_delivery", Value::Object(payload));
    if let Some(delivery) = item["id"].as_str().and_then(|id| id.parse().ok()) {
        command.id = accept(delivery).id;
    }
    command
}

/// RF-12: a number a message names, saved with what it is (`save_recipient`'s input, checked by HomeFund). The id
/// comes from the number, so a Retry after a save whose answer was lost never saves it twice (RF-39).
pub fn save_recipient(recipient: Value) -> Command {
    let number = recipient["identifier"].to_string();
    let mut command = Command::new(ID, "save_recipient", recipient);
    command.id = Uuid::new_v5(
        &Uuid::NAMESPACE_OID,
        format!("{ID}.save_recipient:{number}").as_bytes(),
    );
    command
}
