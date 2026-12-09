use std::sync::Arc;

use serde_json::{Value, json};
use tauri::State;
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use super::outbox::{Delivery, deliver};
use crate::core::command::Card;
use crate::core::outbox::Outbox;
use crate::modules::homefund::{HomeFundConnector, inbox};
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
pub async fn inbox_accept(outbox: State<'_, Arc<Outbox>>, id: Uuid) -> Result<Delivery, PortError> {
    deliver(&outbox, &inbox::accept(id)).await
}

#[tauri::command]
pub async fn inbox_reject(outbox: State<'_, Arc<Outbox>>, id: Uuid) -> Result<Delivery, PortError> {
    deliver(&outbox, &inbox::reject(id)).await
}

/// Edit: the delivery (a `list_inbox` item) as a card, saved with `confirm` like any other.
#[tauri::command]
pub fn inbox_card(registry: State<Registry>, item: Value) -> Result<Card, ErrorDto> {
    Ok(registry.read().unwrap().card(inbox::edit(&item).into())?)
}

#[tauri::command]
pub async fn save_recipient(
    outbox: State<'_, Arc<Outbox>>,
    recipient: Value,
) -> Result<Delivery, PortError> {
    deliver(&outbox, &inbox::save_recipient(recipient)).await
}
