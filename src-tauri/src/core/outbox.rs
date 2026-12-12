//! Outbox (RF-09, RF-39): a confirmed command is saved, then sent while the person waits, and the history keeps it
//! forever with how it went. Nothing retries it in the background: whoever confirmed it gets the error and decides,
//! and sending the same command again (same id) never applies it twice.

use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::time::Instant;

use serde::Serialize;
use serde_json::Value;
use tokio::sync::Mutex;

use super::command::{Command, Labels};
use crate::ports::{ModuleConnector, PortError, Store};

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CommandStatus {
    /// Being sent now.
    Pending,
    Sent,
    /// The app refused it or didn't answer; it can be sent again with the same id.
    Failed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub command: Command,
    pub status: CommandStatus,
    /// Unix time in milliseconds.
    pub saved_at: i64,
    /// What its card showed for ids and amounts, so the history reads like it (RF-09).
    pub labels: Labels,
    /// What the app flagged in what it wrote, for the person to fix there (RF-11).
    pub warnings: Vec<String>,
}

/// The app's warnings on a write (HomeFund: what was written probably doesn't follow its money model, RF-11), as
/// their messages: `[{ code, message }]` or plain strings.
pub fn warnings(answer: &Value) -> Vec<String> {
    let items = answer.get("warnings").and_then(Value::as_array);
    items
        .into_iter()
        .flatten()
        .filter_map(|item| item.get("message").unwrap_or(item).as_str())
        .map(str::to_string)
        .collect()
}

pub struct Outbox {
    store: Arc<dyn Store>,
    connectors: RwLock<HashMap<String, Arc<dyn ModuleConnector>>>,
    // One delivery at a time: two Enters on the same command never send it twice.
    sending: Mutex<()>,
}

impl Outbox {
    pub fn new(store: Arc<dyn Store>) -> Self {
        Self {
            store,
            connectors: RwLock::default(),
            sending: Mutex::default(),
        }
    }

    /// Each module registers the connector its commands are sent through.
    pub fn connect(&self, connector: Arc<dyn ModuleConnector>) {
        let module = connector.module().to_string();
        self.connectors.write().unwrap().insert(module, connector);
    }

    /// The module's connector, which also answers the card's option lists (RF-03).
    pub fn connector(&self, module: &str) -> Option<Arc<dyn ModuleConnector>> {
        self.connectors.read().unwrap().get(module).cloned()
    }

    /// Enter, or Retry: saves the command and sends it now. A command already sent is not sent again. On any error
    /// it stays in the history as failed: `Unavailable` (the app didn't answer) or `Failed` (the app refused it).
    pub async fn confirm(&self, command: &Command) -> Result<(), PortError> {
        self.confirm_answer(command).await.map(drop)
    }

    /// `confirm`, with the app's answer; `None` when the command had already been sent.
    pub async fn confirm_answer(&self, command: &Command) -> Result<Option<Value>, PortError> {
        let _sending = self.sending.lock().await;
        let name = format!(
            "{}.{} command {}",
            command.module, command.action, command.id
        );
        if !self
            .store
            .push_outbox(&self.without_secrets(command))
            .await?
        {
            log::info!("send {name}: already sent, not sent again");
            return Ok(None);
        }
        // RF-67: the send's start, end and failure, by the command's name and id; never its payload.
        log::info!("send {name} started");
        let started = Instant::now();
        let result = self.deliver(command).await;
        let ms = started.elapsed().as_millis();
        match &result {
            Ok(answer) => log::info!(
                "send {name}: sent in {ms} ms, {} warnings",
                warnings(answer).len()
            ),
            Err(e) => log::warn!("send {name}: failed in {ms} ms: {}", e.summary()),
        }
        if result.is_err() {
            self.store.mark_failed(command.id).await?;
        }
        result.map(Some)
    }

    /// A command is being sent right now.
    pub fn sending(&self) -> bool {
        self.sending.try_lock().is_err()
    }

    /// Returns once no command is being sent.
    pub async fn idle(&self) {
        drop(self.sending.lock().await);
    }

    /// RNF-09: what the history keeps of `command`: everything but its secrets, which only travel to the app. Nothing
    /// is ever resent from the history (a retry comes from the card), so the value is never needed there.
    fn without_secrets(&self, command: &Command) -> Command {
        let mut kept = command.clone();
        let secrets = self
            .connector(&command.module)
            .map_or(&[][..], |connector| {
                connector.secret_fields(&command.action)
            });
        if let Some(fields) = kept.payload.as_object_mut() {
            for field in secrets {
                fields.remove(*field);
            }
        }
        kept
    }

    async fn deliver(&self, command: &Command) -> Result<Value, PortError> {
        let connector = self.connector(&command.module).ok_or_else(|| {
            PortError::Unavailable(format!("no connector for {}", command.module))
        })?;
        let answer = connector.execute(command).await?;
        self.store.mark_sent(command.id, &warnings(&answer)).await?;
        Ok(answer)
    }
}
