//! Traits shared across tasks: each has a real adapter and, in tests, a fake one.
//! OS-specific traits (foreground window, audio, speech…) are added by the task that uses them.

use std::time::SystemTime;

use async_trait::async_trait;
use serde_json::Value;
use uuid::Uuid;

use crate::core::command::Command;
use crate::core::module::ModuleSpec;
use crate::core::outbox::HistoryEntry;

#[derive(Debug, thiserror::Error)]
pub enum PortError {
    /// No internet, no session or the app does not respond: pending work goes to the queue (RF-38, RF-39).
    #[error("unavailable: {0}")]
    Unavailable(String),
    #[error("{0}")]
    Failed(String),
}

/// Claude: turns a phrase into a command for one of the enabled modules.
#[async_trait]
pub trait Interpreter: Send + Sync {
    async fn interpret(&self, text: &str, modules: &[&ModuleSpec]) -> Result<Command, PortError>;
}

/// An app (HomeFund, Nodex…). Must use `command.id` to never apply the same command twice.
#[async_trait]
pub trait ModuleConnector: Send + Sync {
    fn module(&self) -> &'static str;
    async fn execute(&self, command: &Command) -> Result<Value, PortError>;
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
    async fn queue(&self) -> Result<Vec<String>, PortError>;
    async fn take_queue(&self) -> Result<Vec<String>, PortError>;
}

pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, PortError>;
    fn set(&self, key: &str, value: &str) -> Result<(), PortError>;
    fn delete(&self, key: &str) -> Result<(), PortError>;
}

pub trait Notifier: Send + Sync {
    fn notify(&self, title: &str, body: &str) -> Result<(), PortError>;
}

pub trait Clock: Send + Sync {
    fn now(&self) -> SystemTime;
}
