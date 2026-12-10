use std::sync::Arc;

use serde_json::{Value, json};
use tauri::State;
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use crate::core::command::{Card, Draft, Labels};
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

/// Edit: the delivery (a `list_inbox` item) as a card, saved with `confirm` like any other. It reads like the bar's:
/// accounts and categories by name, the amount in its account's currency, and no `id` or `kind` to type over.
#[tauri::command]
pub async fn inbox_card(
    registry: State<'_, Registry>,
    homefund: State<'_, Arc<HomeFundConnector>>,
    item: Value,
) -> Result<Card, ErrorDto> {
    let command = inbox::edit(&item);
    // Names only help: without them the card still shows, with its ids.
    let accounts = homefund
        .query("list_accounts", json!({}))
        .await
        .unwrap_or_default();
    let categories = homefund
        .query("list_categories", json!({}))
        .await
        .unwrap_or_default();
    let row = |rows: &Value, id: &str| {
        rows.as_array()
            .and_then(|rows| rows.iter().find(|row| row["id"] == id))
            .cloned()
    };
    let mut labels = Labels::new();
    for (field, value) in command.payload.as_object().into_iter().flatten() {
        let Some(id) = value.as_str() else { continue };
        let found = match field.as_str() {
            "categoryId" => row(&categories, id),
            "accountId" | "fromAccountId" | "toAccountId" => row(&accounts, id),
            _ => None,
        };
        let Some(found) = found else { continue };
        if let Some(name) = found["name"].as_str() {
            labels.insert(format!("/{field}"), name.to_string());
        }
        if field != "toAccountId"
            && let Some(currency) = found["currency"].as_str()
        {
            labels.insert("/amountCents".into(), currency.to_string());
        }
    }
    let mut card = registry.read().unwrap().card(Draft {
        command,
        labels,
        notes: Labels::new(),
    })?;
    card.fields.retain(|f| f.name != "id" && f.name != "kind");
    Ok(card)
}

#[tauri::command]
pub async fn save_recipient(
    outbox: State<'_, Arc<Outbox>>,
    recipient: Value,
) -> Result<(), PortError> {
    outbox.confirm(&inbox::save_recipient(recipient)).await
}
