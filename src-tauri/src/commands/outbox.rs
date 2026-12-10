use std::error::Error;
use std::fs;
use std::sync::Arc;

use serde::Serialize;
use tauri::{App, Manager, State};

use super::error::ErrorDto;
use super::modules::Registry;
use crate::adapters::store::SqlCipherStore;
use crate::core::command::Command;
use crate::core::outbox::{HistoryEntry, Outbox};
use crate::ports::{PortError, SecretStore, Store};
use crate::testing::TestMcp;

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

#[tauri::command]
pub async fn queue(store: State<'_, Arc<dyn Store>>) -> Result<Vec<String>, ErrorDto> {
    Ok(store.queue().await?)
}

/// Opens the encrypted store and starts the outbox retries. Without the store Nexus does not start:
/// it never falls back to an unencrypted database.
pub fn setup(app: &App) -> Result<(), Box<dyn Error>> {
    let secrets = app.state::<Arc<dyn SecretStore>>();
    let dir = app.path().app_data_dir()?;
    fs::create_dir_all(&dir)?;
    let db = Arc::new(SqlCipherStore::open(
        &dir.join("nexus.db"),
        secrets.as_ref(),
    )?);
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
