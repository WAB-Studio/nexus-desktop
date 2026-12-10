use std::sync::Arc;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use super::outbox::MODULE_UNAVAILABLE;
use crate::core::command::{Card, Command};
use crate::core::outbox::Outbox;
use crate::modules::homefund::{HomeFundConnector, ID, inbox};
use crate::ports::{ModuleConnector, PortError};

/// RF-12: the pending deliveries as HomeFund's `list_inbox` answers them.
#[tauri::command]
pub async fn inbox_list(homefund: State<'_, Arc<HomeFundConnector>>) -> Result<Value, PortError> {
    homefund.query("list_inbox", json!({})).await
}

/// For saving a number as one of the person's accounts.
#[tauri::command]
pub async fn inbox_accounts(
    homefund: State<'_, Arc<HomeFundConnector>>,
) -> Result<Value, PortError> {
    homefund.query("list_accounts", json!({})).await
}

#[tauri::command]
pub async fn inbox_accept(
    app: AppHandle,
    outbox: State<'_, Arc<Outbox>>,
    id: Uuid,
) -> Result<(), PortError> {
    send(&app, &outbox, inbox::accept(id)).await
}

#[tauri::command]
pub async fn inbox_reject(
    app: AppHandle,
    outbox: State<'_, Arc<Outbox>>,
    id: Uuid,
) -> Result<(), PortError> {
    send(&app, &outbox, inbox::reject(id)).await
}

/// Edit: the delivery (a `list_inbox` item) as a card, saved with `confirm` like any other.
#[tauri::command]
pub fn inbox_card(registry: State<Registry>, item: Value) -> Result<Card, ErrorDto> {
    Ok(registry.read().unwrap().card(inbox::edit(&item).into())?)
}

#[tauri::command]
pub async fn save_recipient(
    app: AppHandle,
    outbox: State<'_, Arc<Outbox>>,
    recipient: Value,
) -> Result<(), PortError> {
    send(&app, &outbox, inbox::save_recipient(recipient)).await
}

/// As `confirm`: a HomeFund that doesn't answer keeps the command queued and only shows the one-line notice.
async fn send(app: &AppHandle, outbox: &Outbox, command: Command) -> Result<(), PortError> {
    match outbox.confirm(&command).await {
        Err(PortError::Unavailable(_)) => {
            let _ = app.emit(MODULE_UNAVAILABLE, json!({ "module": ID }));
            Ok(())
        }
        result => result,
    }
}
