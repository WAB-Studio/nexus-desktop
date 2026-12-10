use std::error::Error;
use std::fs;
use std::sync::Arc;

use serde::Serialize;
use tauri::{App, AppHandle, Manager, State};
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use crate::adapters::store::SqlCipherStore;
use crate::core::command::Command;
use crate::core::outbox::{HistoryEntry, Outbox};
use crate::core::queue::{PhraseQueue, QueuedText};
use crate::ports::{PortError, SecretStore, Store};
use crate::testing::TestMcp;

const DB_TRIES: u32 = 10;
const DB_RETRY: std::time::Duration = std::time::Duration::from_millis(300);

/// What happened on Enter (RF-39): `Queued` means the module didn't respond; the command stays saved
/// and is retried, and the bar shows a one-line notice.
#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Delivery {
    Sent,
    Queued,
}

/// Enter on a card. A module that does not respond is not an error.
#[tauri::command]
pub async fn confirm(
    registry: State<'_, Registry>,
    outbox: State<'_, Arc<Outbox>>,
    test: State<'_, TestMcp>,
    command: Command,
) -> Result<Delivery, ErrorDto> {
    // The card may have been edited by hand after it was validated.
    registry.read().unwrap().card(command.clone().into())?;
    let delivery = deliver(&outbox, &command).await?;
    if let Delivery::Queued = delivery {
        test.notices.bar("queued");
    }
    Ok(delivery)
}

/// Saves and sends `command`; a module that doesn't answer is `Queued`, not an error.
pub async fn deliver(outbox: &Outbox, command: &Command) -> Result<Delivery, PortError> {
    match outbox.confirm(command).await {
        Ok(()) => Ok(Delivery::Sent),
        Err(PortError::Unavailable(_)) => Ok(Delivery::Queued),
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub async fn history(store: State<'_, Arc<dyn Store>>) -> Result<Vec<HistoryEntry>, ErrorDto> {
    Ok(store.history().await?)
}

/// The Queue view (RF-38, RF-39): texts waiting for Claude and commands waiting for their module.
#[derive(Serialize)]
pub struct Pending {
    texts: Vec<QueuedText>,
    commands: Vec<Command>,
}

#[tauri::command]
pub async fn queue(store: State<'_, Arc<dyn Store>>) -> Result<Pending, ErrorDto> {
    Ok(Pending {
        texts: store.queue().await?,
        commands: store.pending_outbox().await?,
    })
}

/// Drops a queued text (`text`) or a pending command (`command`); with neither, everything pending.
#[tauri::command]
pub async fn discard_pending(
    store: State<'_, Arc<dyn Store>>,
    queue: State<'_, Arc<PhraseQueue>>,
    outbox: State<'_, Arc<Outbox>>,
    text: Option<i64>,
    command: Option<Uuid>,
) -> Result<(), ErrorDto> {
    if text.is_none() && command.is_none() {
        for queued in store.queue().await? {
            queue.take(queued.id).await?;
        }
        for pending in store.pending_outbox().await? {
            outbox.discard(pending.id).await?;
        }
    }
    if let Some(id) = text {
        queue.take(id).await?;
    }
    if let Some(id) = command {
        outbox.discard(id).await?;
    }
    Ok(())
}

/// Retry on a queued text: it leaves the queue and the bar interprets it now, as if just typed; if Claude is
/// still away, the bar queues it again.
#[tauri::command]
pub async fn retry_queued(
    app: AppHandle,
    queue: State<'_, Arc<PhraseQueue>>,
    id: i64,
) -> Result<(), ErrorDto> {
    if let Some(text) = queue.take(id).await? {
        crate::bar::ask(&app, &text, None);
    }
    Ok(())
}

/// Opens the encrypted store and starts the outbox retries. Without the store Nexus does not start:
/// it never falls back to an unencrypted database.
pub fn setup(app: &App) -> Result<(), Box<dyn Error>> {
    let secrets = app.state::<Arc<dyn SecretStore>>();
    let dir = app.path().app_data_dir()?;
    fs::create_dir_all(&dir)?;
    let path = dir.join("nexus.db");
    // A Nexus that is quitting may still hold the file for a moment (RNF-11: why it failed reaches the log).
    let mut tries = 0;
    let db = loop {
        match SqlCipherStore::open(&path, secrets.as_ref()) {
            Ok(db) => break Arc::new(db),
            Err(e) if tries < DB_TRIES => {
                log::warn!("database not opened, trying again: {e}");
                tries += 1;
                std::thread::sleep(DB_RETRY);
            }
            Err(e) => return Err(e.into()),
        }
    };
    // Settings' database section (RF-42) and TimeLog's `ActivityStore` need the concrete store; the rest of
    // Nexus sees the port.
    app.manage(db.clone());
    let store: Arc<dyn Store> = db;
    let outbox = Arc::new(Outbox::new(store.clone()));
    let retries = outbox.clone();
    tauri::async_runtime::spawn(async move { retries.run_retries().await });
    app.manage(store);
    app.manage(outbox);
    Ok(())
}
