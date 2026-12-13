//! Traits shared across tasks: each has a real adapter and, in tests, a fake one.
//! OS-specific traits (foreground window, audio, speech…) are added by the task that uses them.

pub mod activity;
pub mod app_probe;
pub mod assistant;
pub mod audio;
pub mod backup;
pub mod chat;
pub mod extractor;
pub mod focus;
pub mod mail;
pub mod meeting_directory;
pub mod meeting_library;
pub mod meeting_store;
pub mod pc;
pub mod reminders;
pub mod selection;
pub mod speech;
pub mod transcription;
pub mod wake;

use std::time::SystemTime;

use async_trait::async_trait;
use serde_json::Value;
use uuid::Uuid;

use crate::core::command::{Command, Draft, Labels};
use crate::core::module::ModuleSpec;
use crate::core::outbox::HistoryEntry;

/// Reaches the UI as `{ code, detail }` (`unavailable` / `failed` / `sign_in_required`).
#[derive(Debug, serde::Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum PortError {
    /// No internet, no session or the app does not respond: the person retries, or a background job does (RF-38,
    /// RF-39).
    #[error("unavailable: {0}")]
    Unavailable(String),
    #[error("{0}")]
    Failed(String),
    /// A failure too, not retried: the apps refused the session even after refreshing it.
    #[error("sign in again: {0}")]
    SignInRequired(String),
    /// A connector refused it before the app saw it; `code` is the i18n key of the text, e.g.
    /// `homefund.errors.personExists`.
    #[serde(untagged)]
    #[error("refused: {code}: {detail}")]
    Refused { code: &'static str, detail: String },
}

impl PortError {
    /// What a log line says of a failure that came from an app (RF-67): its kind, and the reason only when it is a
    /// network or sign-in failure; an app's refusal can quote what was sent to it.
    pub fn summary(&self) -> String {
        match self {
            Self::Unavailable(reason) => {
                format!(
                    "unavailable: {}",
                    reason.chars().take(120).collect::<String>()
                )
            }
            Self::SignInRequired(_) => "sign in required".to_string(),
            Self::Failed(_) => "refused by the app".to_string(),
            Self::Refused { code, .. } => format!("refused: {code}"),
        }
    }
}

/// What Claude made of a phrase (RF-02, RF-04, RF-05).
#[derive(Debug, Clone, PartialEq)]
pub enum Interpretation {
    /// With the labels Claude read while looking the ids up.
    Command(Draft),
    /// Unsure which module: the 2 or 3 most likely, most likely first.
    Choices(Vec<String>),
    /// A question, answered by reading the apps' data.
    Answer(Answer),
}

/// RF-05: a question's answer, read from the apps and never written to them.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Answer {
    pub text: String,
    /// Where its data came from, shown as links to each module's view.
    #[serde(default)]
    pub sources: Vec<Source>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Source {
    pub module: String,
    /// The item, as a person names it ("Movements, November 2026", a note's title).
    pub label: String,
}

/// A photo, screenshot or PDF page pasted or dropped into the bar with the phrase (a receipt, RF-49). Only ever kept
/// in memory and sent to Claude: never written to disk or logged (RNF-11), so `Debug` shows only its type and size.
#[derive(Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Image {
    /// `image/png`, `image/jpeg`, `image/webp` or `application/pdf`.
    pub media_type: String,
    /// Base64, without a `data:` prefix.
    pub data: String,
}

impl std::fmt::Debug for Image {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Image({}, {} bytes)", self.media_type, self.data.len())
    }
}

/// Claude: turns a phrase into a command for one of `modules`, or answers it.
#[async_trait]
pub trait Interpreter: Send + Sync {
    /// `current`: the card being corrected by text (RF-03). `picked`: the person chose `modules` (one) from the
    /// choices (RF-04): the app is decided, so only its schemas and read tools are offered and no "choices" can
    /// come back; an answer may still ask for missing data. `piece` gets an answer's text as it is written (RF-05),
    /// never a command's. `image`: read together
    /// with the phrase (RF-49).
    async fn interpret(
        &self,
        text: &str,
        image: Option<&Image>,
        current: Option<&Draft>,
        modules: &[ModuleSpec],
        picked: bool,
        piece: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError>;
}

/// An app (HomeFund, Nodex…). Must use `command.id` to never apply the same command twice.
#[async_trait]
pub trait ModuleConnector: Send + Sync {
    fn module(&self) -> &'static str;
    async fn execute(&self, command: &Command) -> Result<Value, PortError>;

    /// RNF-09: the top-level fields of `action` that carry a password or a key: sent to the app, never kept by Nexus.
    fn secret_fields(&self, _action: &str) -> &'static [&'static str] {
        &[]
    }

    /// RF-70: the writes one card stands for (several Nodex notes), each with its name for the person, sent one by
    /// one through the outbox; `None`: the command goes whole.
    fn parts(&self, _command: &Command) -> Option<Vec<(String, Command)>> {
        None
    }

    /// Calls one of the app's read-only tools (the card's option lists, RF-03).
    async fn query(&self, tool: &str, _arguments: Value) -> Result<Value, PortError> {
        Err(PortError::Failed(format!(
            "{} has no read-only tool {tool}",
            self.module()
        )))
    }
}

/// Local storage: the outbox and history of confirmed commands (RF-09).
#[async_trait]
pub trait Store: Send + Sync {
    /// Saves a confirmed command as pending, or sets one saved before back to pending with this payload (a retry or
    /// a corrected card). Returns `false` if that `id` was already sent: it must not be sent again.
    async fn push_outbox(&self, command: &Command) -> Result<bool, PortError>;
    /// With the app's warnings on what it wrote (RF-11), kept for the history.
    async fn mark_sent(&self, id: Uuid, warnings: &[String]) -> Result<(), PortError>;
    /// The module refused it or didn't answer.
    async fn mark_failed(&self, id: Uuid) -> Result<(), PortError>;
    /// What the card showed for its ids and amounts, for the history only (RF-09).
    async fn save_labels(&self, _id: Uuid, _labels: &Labels) -> Result<(), PortError> {
        Ok(())
    }
    /// Every saved command with its status, newest first; kept forever (RF-09, RNF-10).
    async fn history(&self) -> Result<Vec<HistoryEntry>, PortError>;
}

pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, PortError>;
    fn set(&self, key: &str, value: &str) -> Result<(), PortError>;
    fn delete(&self, key: &str) -> Result<(), PortError>;
}

/// A desktop notification (RF-36). Everything goes through `Notifier`, so it can be held during a meeting (RF-37).
#[derive(Debug, Clone, PartialEq)]
pub struct Notification {
    /// Its switch in Settings › Focus (`core::notifications::KINDS`).
    pub kind: String,
    pub title: String,
    pub body: String,
    pub actions: Vec<NotificationAction>,
}

/// A button; pressing it hands `id` back to the app (`adapters::windows::toast::NOTIFICATION_ACTION`).
#[derive(Debug, Clone, PartialEq)]
pub struct NotificationAction {
    pub id: String,
    pub label: String,
}

pub trait Notifier: Send + Sync {
    fn notify(&self, notification: Notification) -> Result<(), PortError>;
}

/// The conditions already notified, kept across restarts and updates (`core::notices`).
pub trait NoticeMemory: Send + Sync {
    /// Marks `kind` as notified: `true` only if it wasn't already.
    fn first_notice(&self, kind: &str) -> Result<bool, PortError>;
    /// The condition ended: the next time it happens is new.
    fn forget_notice(&self, kind: &str) -> Result<(), PortError>;
}

/// An item of Nexus' own in the Inbox: something a background check told (RF-46), kept until dismissed.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct InboxNote {
    pub kind: String,
    pub title: String,
    pub body: String,
}

pub trait InboxNotes: Send + Sync {
    /// Saves it, or leaves the one already saved for `kind`.
    fn add_note(&self, kind: &str, title: &str, body: &str) -> Result<(), PortError>;
    /// Newest first.
    fn notes(&self) -> Result<Vec<InboxNote>, PortError>;
    fn dismiss_note(&self, kind: &str) -> Result<(), PortError>;
}

pub trait Clock: Send + Sync {
    fn now(&self) -> SystemTime;
}
