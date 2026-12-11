//! RF-61: the Inbox reviewed by talking to Claude. Nexus loads the pending deliveries and the ids they need, Claude
//! investigates with HomeFund's read tools and proposes the whole batch, the user corrects it in conversation, and
//! only a yes to the batch last shown writes it, one delivery at a time through the outbox. Claude never holds a
//! write tool: whatever it says, nothing reaches HomeFund that the user didn't see in a batch and say yes to.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use super::{ID, inbox, review_prompt};
use crate::core::command::Command;
use crate::core::options::list_rows;
use crate::core::outbox::{Outbox, warnings};
use crate::ports::chat::Chat;
use crate::ports::{ModuleConnector, PortError};

/// What Nexus reads before the first turn: the deliveries and the ids HomeFund's rules require before writing.
const CONTEXT: &[&str] = &[
    "list_inbox",
    "list_accounts",
    "list_categories",
    "list_debts",
    "list_persons",
    "list_recipients",
];

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    User,
    Claude,
    /// What Nexus did: the results of a write.
    Nexus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub role: Role,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub batch: Option<Vec<Item>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub results: Option<Vec<Outcome>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Decision {
    Accept,
    Reject,
    DebtPayment,
}

/// One delivery of a proposed batch, as Claude proposes it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub n: u32,
    pub delivery_id: Uuid,
    pub decision: Decision,
    /// `accept`: what changes from the delivery's proposal; `debt_payment`: `record_debt_payment`'s input.
    #[serde(default)]
    pub fields: Value,
    /// `save_recipient`'s input, once the user said what an unknown number is.
    #[serde(default)]
    pub recipient: Option<Value>,
    /// The table's columns: kind, amount, account, category, person, description.
    pub show: Value,
    pub why: String,
    /// Claude's question when unsure; empty when not.
    #[serde(default)]
    pub doubt: String,
}

/// How writing one item went.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub n: u32,
    pub saved: bool,
    pub warnings: Vec<String>,
    /// HomeFund's reason, or why it didn't answer.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Deserialize)]
struct Reply {
    text: String,
    batch: Option<Vec<Item>>,
    apply: Option<Vec<u32>>,
}

/// What the panel shows.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewView {
    pub messages: Vec<Message>,
    /// The items of the batch waiting for a yes, if one is.
    pub pending: usize,
    pub done: usize,
    pub total: usize,
}

/// A review, kept for the app's session: the panel can close and open again where it was.
pub struct Review {
    system: String,
    context: String,
    total: usize,
    messages: Vec<Message>,
    /// The batch last shown, until it is written or replaced.
    pending: Option<Vec<Item>>,
    done: BTreeSet<Uuid>,
}

impl Review {
    /// Reads the Inbox and the lists its ids come from. `rules`: the person's HomeFund rules (RF-41).
    pub async fn load(homefund: &dyn ModuleConnector, rules: &str) -> Result<Self, PortError> {
        let mut data = serde_json::Map::new();
        for tool in CONTEXT {
            data.insert(tool.to_string(), homefund.query(tool, json!({})).await?);
        }
        Ok(Self {
            system: review_prompt::system(rules),
            total: list_rows(&data["list_inbox"]).len(),
            context: Value::Object(data).to_string(),
            messages: Vec::new(),
            pending: None,
            done: BTreeSet::new(),
        })
    }

    pub fn view(&self) -> ReviewView {
        ReviewView {
            messages: self.messages.clone(),
            pending: self.pending.as_ref().map_or(0, Vec::len),
            done: self.done.len(),
            total: self.total,
        }
    }

    /// Claude has not answered yet: the first turn failed or never ran.
    pub fn unopened(&self) -> bool {
        self.messages.iter().all(|m| m.role != Role::Claude)
    }

    /// The first turn: Claude investigates and proposes the batch.
    pub async fn open(&mut self, chat: &dyn Chat, piece: Piece<'_>) -> Result<(), PortError> {
        self.ask(chat, piece).await.map(drop)
    }

    /// The user's message. If Claude can't answer, it is taken back, for the panel to keep it in the input (RF-38).
    pub async fn send(
        &mut self,
        text: &str,
        chat: &dyn Chat,
        outbox: &Outbox,
        piece: Piece<'_>,
    ) -> Result<(), PortError> {
        self.messages.push(message(Role::User, text));
        match self.ask(chat, piece).await {
            Ok(Some(numbers)) => self.write(&numbers, chat, outbox, piece).await,
            Ok(None) => Ok(()),
            Err(e) => {
                self.messages.pop();
                Err(e)
            }
        }
    }

    /// The panel's own yes: the whole batch last shown.
    pub async fn apply_all(
        &mut self,
        chat: &dyn Chat,
        outbox: &Outbox,
        piece: Piece<'_>,
    ) -> Result<(), PortError> {
        let all: Vec<u32> = self.pending.iter().flatten().map(|item| item.n).collect();
        self.write(&all, chat, outbox, piece).await
    }

    /// One turn of Claude's. Returns the items to write when it took the user's message as a yes to the batch
    /// already shown.
    async fn ask(
        &mut self,
        chat: &dyn Chat,
        piece: Piece<'_>,
    ) -> Result<Option<Vec<u32>>, PortError> {
        let prompt = self.prompt();
        let reply = chat
            .turn(
                &self.system,
                &prompt,
                &review_prompt::schema(),
                &[ID],
                piece,
            )
            .await?;
        let reply: Reply = serde_json::from_value(reply)
            .map_err(|e| PortError::Failed(format!("review reply: {e}")))?;
        let mut said = message(Role::Claude, &reply.text);
        // A batch Claude just wrote has not been seen: a yes in the same reply can't be for it.
        if let Some(batch) = reply.batch {
            said.batch = Some(batch.clone());
            self.pending = Some(batch);
            self.messages.push(said);
            return Ok(None);
        }
        self.messages.push(said);
        let spoke = self
            .messages
            .iter()
            .rev()
            .nth(1)
            .is_some_and(|m| m.role == Role::User);
        Ok(reply.apply.filter(|_| spoke && self.pending.is_some()))
    }

    /// Writes the items `numbers` names of the batch last shown, then lets Claude explain any failure or warning.
    async fn write(
        &mut self,
        numbers: &[u32],
        chat: &dyn Chat,
        outbox: &Outbox,
        piece: Piece<'_>,
    ) -> Result<(), PortError> {
        let Some(batch) = self.pending.take() else {
            return Ok(());
        };
        let mut results = Vec::new();
        for item in batch.iter().filter(|item| numbers.contains(&item.n)) {
            let outcome = write_item(item, outbox).await;
            if outcome.saved {
                self.done.insert(item.delivery_id);
            }
            results.push(outcome);
        }
        let troubled = results.iter().any(|r| !r.saved || !r.warnings.is_empty());
        self.messages.push(Message {
            role: Role::Nexus,
            text: String::new(),
            batch: None,
            results: Some(results),
        });
        // The results are already on screen: Claude's explanation only adds to them.
        if troubled && let Err(e) = self.ask(chat, piece).await {
            log::warn!("review: no explanation of the results: {e}");
        }
        Ok(())
    }

    /// The whole conversation, sent with every turn after the data it started from.
    fn prompt(&self) -> String {
        let mut prompt = format!(
            "Today is {}. The app's language is {}.\n<homefund_data>\n{}\n</homefund_data>\n",
            chrono::Local::now().format("%Y-%m-%d"),
            if crate::i18n::language() == "es" {
                "Spanish"
            } else {
                "English"
            },
            self.context
        );
        if self.messages.is_empty() {
            prompt.push_str("\nThe user opened the review: investigate every pending delivery and propose the batch.");
            return prompt;
        }
        prompt.push_str("\nThe conversation so far:\n");
        for m in &self.messages {
            let who = match m.role {
                Role::User => "User",
                Role::Claude => "You",
                Role::Nexus => "Nexus",
            };
            prompt.push_str(&format!("\n[{who}] {}", m.text));
            if let Some(batch) = &m.batch {
                prompt.push_str(&format!("\nbatch: {}", json!(batch)));
            }
            if let Some(results) = &m.results {
                prompt.push_str(&format!("\nresults: {}", json!(results)));
            }
        }
        prompt.push_str("\n\nReply to the last message.");
        prompt
    }
}

pub type Piece<'a> = &'a (dyn for<'b> Fn(&'b str) + Send + Sync);

fn message(role: Role, text: &str) -> Message {
    Message {
        role,
        text: text.into(),
        batch: None,
        results: None,
    }
}

/// One item through the outbox. Every command's id comes from the delivery, so a yes said twice, or a retry, never
/// writes it twice (RF-39).
async fn write_item(item: &Item, outbox: &Outbox) -> Outcome {
    let mut outcome = Outcome {
        n: item.n,
        saved: false,
        warnings: Vec::new(),
        error: None,
    };
    let mut commands = Vec::new();
    if let Some(recipient) = &item.recipient {
        commands.push(inbox::save_recipient(recipient.clone()));
    }
    let delivery = item.delivery_id;
    match item.decision {
        Decision::Accept => {
            let mut payload = item.fields.as_object().cloned().unwrap_or_default();
            payload.remove("occurredOn");
            payload.insert("id".into(), json!(delivery));
            let mut command = Command::new(ID, "accept_delivery", Value::Object(payload));
            command.id = inbox::accept(delivery).id;
            commands.push(command);
        }
        Decision::Reject => commands.push(inbox::reject(delivery)),
        Decision::DebtPayment => {
            let mut command = Command::new(ID, "debt_payment", item.fields.clone());
            command.id = Uuid::new_v5(&delivery, b"debt_payment");
            // Recorded as the payment it is, the delivery leaves the Inbox.
            commands.extend([command, inbox::reject(delivery)]);
        }
    }
    for command in &commands {
        match outbox.confirm_answer(command).await {
            Ok(answer) => outcome
                .warnings
                .extend(answer.as_ref().map(warnings).unwrap_or_default()),
            Err(e) => {
                outcome.error = Some(e.to_string());
                return outcome;
            }
        }
    }
    outcome.saved = true;
    outcome
}
