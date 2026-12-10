//! Outbox (RF-09, RF-39): a confirmed command is saved before it is sent, and leaves the outbox only once its
//! module took it or rejected it. The history keeps it forever.

use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use serde::Serialize;
use tokio::sync::{Mutex, Notify};
use uuid::Uuid;

use super::command::Command;
use crate::ports::{ModuleConnector, PortError, Store};

const FIRST_RETRY: Duration = Duration::from_secs(5);
const MAX_RETRY: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CommandStatus {
    Pending,
    Sent,
    Failed,
    /// The person dropped it from the Queue before its module took it.
    Discarded,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub command: Command,
    pub status: CommandStatus,
    /// Unix time in milliseconds.
    pub saved_at: i64,
}

pub struct Outbox {
    store: Arc<dyn Store>,
    connectors: RwLock<HashMap<String, Arc<dyn ModuleConnector>>>,
    // One delivery at a time: a confirm and a retry never send the same command twice.
    sending: Mutex<()>,
    wake: Notify,
}

impl Outbox {
    pub fn new(store: Arc<dyn Store>) -> Self {
        Self {
            store,
            connectors: RwLock::default(),
            sending: Mutex::default(),
            wake: Notify::new(),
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

    /// Enter: saves the command and tries to send it. `Unavailable` means it is saved and will be retried.
    pub async fn confirm(&self, command: &Command) -> Result<(), PortError> {
        self.store.push_outbox(command).await?;
        let _sending = self.sending.lock().await;
        let pending = self.store.pending_outbox().await?;
        if !pending.iter().any(|c| c.id == command.id) {
            return Ok(());
        }
        let result = self.deliver(command).await;
        if matches!(result, Err(PortError::Unavailable(_))) {
            self.wake.notify_one();
        }
        result
    }

    /// Drops a pending command; waits for a send in progress, so it is never sent after this returns.
    pub async fn discard(&self, id: Uuid) -> Result<(), PortError> {
        let _sending = self.sending.lock().await;
        self.store.mark_discarded(id).await
    }

    /// Sends every pending command and returns how many are still pending.
    pub async fn retry(&self) -> Result<usize, PortError> {
        let _sending = self.sending.lock().await;
        let mut left = 0;
        for command in self.store.pending_outbox().await? {
            if let Err(PortError::Unavailable(_)) = self.deliver(&command).await {
                left += 1;
            }
        }
        Ok(left)
    }

    /// Retries with exponential backoff while anything is pending, and sleeps until a confirm leaves something.
    pub async fn run_retries(&self) {
        let mut delay = FIRST_RETRY;
        loop {
            match self.retry().await {
                Ok(0) => {
                    self.wake.notified().await;
                    delay = FIRST_RETRY;
                }
                _ => delay = (delay * 2).min(MAX_RETRY),
            }
            tokio::time::sleep(delay).await;
        }
    }

    async fn deliver(&self, command: &Command) -> Result<(), PortError> {
        let connector = self.connector(&command.module).ok_or_else(|| {
            PortError::Unavailable(format!("no connector for {}", command.module))
        })?;
        match connector.execute(command).await {
            Ok(_) => self.store.mark_sent(command.id).await,
            Err(PortError::Failed(e)) => {
                self.store.mark_failed(command.id).await?;
                Err(PortError::Failed(e))
            }
            Err(unavailable) => Err(unavailable),
        }
    }
}
