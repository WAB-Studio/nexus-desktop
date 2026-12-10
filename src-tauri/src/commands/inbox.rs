use std::sync::Arc;

use serde_json::{Value, json};
use tauri::State;
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use crate::core::command::Card;
use crate::core::outbox::Outbox;
use crate::modules::homefund::{HomeFundConnector, inbox};
use crate::ports::{ModuleConnector, PortError};

/// RF-12: the pending deliveries as HomeFund's `list_inbox` answers them.
#[tauri::command]
pub async fn inbox_list(homefund: State<'_, Arc<HomeFundConnector>>) -> Result<Value, PortError> {
    // MCP's structured content is an object, so the list may come wrapped (`{ "items": [...] }`): the UI gets the list.
    Ok(match homefund.query("list_inbox", json!({})).await? {
        Value::Array(items) => Value::Array(items),
        Value::Object(fields) => fields
            .into_iter()
            .find_map(|(_, value)| value.is_array().then_some(value))
            .unwrap_or_else(|| json!([])),
        _ => json!([]),
    })
}

/// For saving a number as one of the person's accounts.
#[tauri::command]
pub async fn inbox_accounts(
    homefund: State<'_, Arc<HomeFundConnector>>,
) -> Result<Value, PortError> {
    homefund.query("list_accounts", json!({})).await
}

/// Accept, Reject and Save number are sent now, like Enter on a card: an error comes back for the view to show
/// with Retry (RF-39).
#[tauri::command]
pub async fn inbox_accept(outbox: State<'_, Arc<Outbox>>, id: Uuid) -> Result<(), PortError> {
    outbox.confirm(&inbox::accept(id)).await
}

#[tauri::command]
pub async fn inbox_reject(outbox: State<'_, Arc<Outbox>>, id: Uuid) -> Result<(), PortError> {
    outbox.confirm(&inbox::reject(id)).await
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
) -> Result<(), PortError> {
    outbox.confirm(&inbox::save_recipient(recipient)).await
}
