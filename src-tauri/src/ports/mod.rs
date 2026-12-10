//! Traits shared across tasks: each has a real adapter and, in tests, a fake one.
//! OS-specific traits (foreground window, audio, speech…) are added by the task that uses them.

pub mod activity;
pub mod app_probe;
pub mod audio;
pub mod extractor;
pub mod mail;
pub mod selection;
pub mod speech;
pub mod transcription;

use std::time::SystemTime;

use async_trait::async_trait;
use serde_json::Value;
use uuid::Uuid;

use crate::core::command::{Command, Draft};
use crate::core::module::ModuleSpec;
use crate::core::outbox::HistoryEntry;
use crate::core::queue::QueuedText;

/// Reaches the UI as `{ code, detail }` (`unavailable` / `failed` / `sign_in_required`).
#[derive(Debug, serde::Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum PortError {
    /// No internet, no session or the app does not respond: pending work goes to the queue (RF-38, RF-39).
    #[error("unavailable: {0}")]
    Unavailable(String),
    #[error("{0}")]
    Failed(String),
    /// A failure too, not retried: the apps refused the session even after refreshing it.
    #[error("sign in again: {0}")]
    SignInRequired(String),
}

/// What Claude made of a phrase (RF-02, RF-04, RF-05).
#[derive(Debug, Clone, PartialEq)]
pub enum Interpretation {
    /// With the labels Claude read while looking the ids up.
    Command(Draft),
    /// Unsure which module: the 2 or 3 most likely, most likely first.
    Choices(Vec<String>),
    /// A question, answered by reading the apps' data.
    Answer(String),
}

/// Claude: turns a phrase into a command for one of `modules`, or answers it.
#[async_trait]
pub trait Interpreter: Send + Sync {
    /// `current`: the card being corrected by text (RF-03).
    async fn interpret(
        &self,
        text: &str,
        current: Option<&Draft>,
        modules: &[ModuleSpec],
    ) -> Result<Interpretation, PortError>;
}

/// An app (HomeFund, Nodex…). Must use `command.id` to never apply the same command twice.
#[async_trait]
pub trait ModuleConnector: Send + Sync {
    fn module(&self) -> &'static str;
    async fn execute(&self, command: &Command) -> Result<Value, PortError>;

    /// Calls one of the app's read-only tools (the card's option lists, RF-03).
    async fn query(&self, tool: &str, _arguments: Value) -> Result<Value, PortError> {
        Err(PortError::Failed(format!(
            "{} has no read-only tool {tool}",
            self.module()
        )))
    }
}

/// Local storage: outbox (confirmed commands), history and queue of uninterpreted text.
#[async_trait]
pub trait Store: Send + Sync {
    /// Saves a confirmed command as pending; saving the same `id` again changes nothing.
    async fn push_outbox(&self, command: &Command) -> Result<(), PortError>;
    async fn pending_outbox(&self) -> Result<Vec<Command>, PortError>;
    /// Leaves the outbox and stays in the history.
    async fn mark_sent(&self, id: Uuid) -> Result<(), PortError>;
    /// The module rejected it: leaves the outbox and stays in the history as failed.
    async fn mark_failed(&self, id: Uuid) -> Result<(), PortError>;
    /// Every saved command with its status, newest first; kept forever (RF-09, RNF-10).
    async fn history(&self) -> Result<Vec<HistoryEntry>, PortError>;
    async fn push_queue(&self, text: &str) -> Result<(), PortError>;
    /// The queued texts, oldest first, without taking them.
    async fn queue(&self) -> Result<Vec<QueuedText>, PortError>;
    /// Removes that queued text; `false` if it was already gone.
    async fn remove_queue(&self, id: i64) -> Result<bool, PortError>;
    /// The person gave up on a pending command: it leaves the outbox and stays in the history as discarded.
    async fn mark_discarded(&self, id: Uuid) -> Result<(), PortError>;
}

pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, PortError>;
    fn set(&self, key: &str, value: &str) -> Result<(), PortError>;
    fn delete(&self, key: &str) -> Result<(), PortError>;
}

/// A desktop notification (RF-36). Everything goes through `Notifier`, so it can be held during a meeting (RF-37).
#[derive(Debug, Clone, PartialEq)]
pub struct Notification {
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

pub trait Clock: Send + Sync {
    fn now(&self) -> SystemTime;
}
