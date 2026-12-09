//! RF-38: with no internet or no Claude session a phrase is saved as typed. When Claude answers again,
//! each queued phrase is interpreted and waits, ready, until the bar shows it; nothing is saved
//! without Enter, because a ready card goes through the bar like any other.

use std::collections::VecDeque;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use serde::Serialize;
use tokio::sync::{Mutex, Notify};

use super::command::Command;
use super::propose::{BarReply, ProposeError, propose};
use super::registry::ModuleRegistry;
use crate::ports::{Interpreter, PortError, Store};

const FIRST_RETRY: Duration = Duration::from_secs(5);
const MAX_RETRY: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct QueuedPhrase {
    pub text: String,
    /// `None`: Claude answered but couldn't make a card; the bar gives the text back to edit.
    pub reply: Option<BarReply>,
}

pub struct PhraseQueue {
    store: Arc<dyn Store>,
    /// Interpretations of the oldest queued texts, in the same order. The text leaves the store
    /// only when the bar takes its card, so a restart interprets it again instead of losing it.
    ready: Mutex<VecDeque<QueuedPhrase>>,
    wake: Notify,
}

impl PhraseQueue {
    pub fn new(store: Arc<dyn Store>) -> Self {
        Self {
            store,
            ready: Mutex::default(),
            wake: Notify::new(),
        }
    }

    /// The bar's phrase. A new phrase Claude can't take goes to the queue; a correction of a card
    /// doesn't, since it means nothing without the card.
    pub async fn ask(
        &self,
        text: &str,
        current: Option<Command>,
        module: Option<&str>,
        interpreter: &dyn Interpreter,
        registry: &RwLock<ModuleRegistry>,
    ) -> Result<BarReply, ProposeError> {
        let correcting = current.is_some();
        let result = match propose(text, current, module, interpreter, registry).await {
            Err(ProposeError::Unavailable(_)) if !correcting => {
                self.store.push_queue(text).await?;
                Ok(BarReply::Queued)
            }
            Err(ProposeError::Unavailable(e)) => return Err(ProposeError::Unavailable(e)),
            other => other,
        };
        // A new text starts the retries; an answer means Claude is back, so they don't wait.
        self.wake.notify_one();
        result
    }

    /// Interprets the queued texts not yet ready and returns how many became ready.
    /// Stops at the first `Unavailable`: Claude is still away.
    pub async fn interpret_queued(
        &self,
        interpreter: &dyn Interpreter,
        registry: &RwLock<ModuleRegistry>,
    ) -> Result<usize, ProposeError> {
        let mut count = 0;
        loop {
            let text = {
                let ready = self.ready.lock().await;
                self.store.queue().await?.into_iter().nth(ready.len())
            };
            let Some(text) = text else {
                return Ok(count);
            };
            let reply = match propose(&text, None, None, interpreter, registry).await {
                Ok(reply) => Some(reply),
                Err(ProposeError::Unavailable(e)) => return Err(ProposeError::Unavailable(e)),
                Err(_) => None,
            };
            self.ready
                .lock()
                .await
                .push_back(QueuedPhrase { text, reply });
            count += 1;
        }
    }

    /// The next ready card for the bar; its text leaves the queue.
    pub async fn next(&self) -> Result<Option<QueuedPhrase>, PortError> {
        let mut ready = self.ready.lock().await;
        let Some(phrase) = ready.pop_front() else {
            return Ok(None);
        };
        self.store.pop_queue().await?;
        Ok(Some(phrase))
    }

    /// While texts wait, retries with backoff (5 s doubling up to 5 min), or right away when a phrase
    /// reaches Claude or a new one is queued. `on_ready` runs when cards became ready.
    pub async fn run(
        &self,
        interpreter: &dyn Interpreter,
        registry: &RwLock<ModuleRegistry>,
        on_ready: impl Fn(),
    ) {
        let mut delay = FIRST_RETRY;
        loop {
            match self.interpret_queued(interpreter, registry).await {
                Ok(count) => {
                    if count > 0 {
                        on_ready();
                    }
                    delay = FIRST_RETRY;
                    self.wake.notified().await;
                }
                Err(_) => {
                    tokio::select! {
                        () = tokio::time::sleep(delay) => {}
                        () = self.wake.notified() => {}
                    }
                    delay = (delay * 2).min(MAX_RETRY);
                }
            }
        }
    }
}
