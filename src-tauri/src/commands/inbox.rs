use std::sync::Arc;

use serde_json::{Value, json};
use tauri::State;
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use crate::adapters::store::SqlCipherStore;
use crate::core::command::{Card, Command, Draft, Labels};
use crate::core::options::list_rows;
use crate::core::outbox::Outbox;
use crate::modules::homefund::{HomeFundConnector, inbox};
use crate::ports::{InboxNote, InboxNotes, ModuleConnector, PortError, Store};

/// RF-12: the pending deliveries as HomeFund's `list_inbox` answers them.
#[tauri::command]
pub async fn inbox_list(homefund: State<'_, Arc<HomeFundConnector>>) -> Result<Value, PortError> {
    // MCP's structured content is an object, so the list may come wrapped (`{ "items": [...] }`): the UI gets the list.
    Ok(Value::Array(
        list_rows(&homefund.query("list_inbox", json!({})).await?).to_vec(),
    ))
}

/// For saving a number as one of the person's accounts.
#[tauri::command]
pub async fn inbox_accounts(
    homefund: State<'_, Arc<HomeFundConnector>>,
) -> Result<Value, PortError> {
    homefund.query("list_accounts", json!({})).await
}

/// Accept, Reject and Save number are sent now, like Enter on a card: an error comes back for the view to show
/// with Retry (RF-39). `labels`: what the row showed (`/id` → "45.900 COP · Market"), so the History names the
/// delivery (R4-17).
#[tauri::command]
pub async fn inbox_accept(
    outbox: State<'_, Arc<Outbox>>,
    store: State<'_, Arc<dyn Store>>,
    id: Uuid,
    labels: Option<Labels>,
) -> Result<(), PortError> {
    decide(&outbox, store.inner().as_ref(), inbox::accept(id), labels).await
}

#[tauri::command]
pub async fn inbox_reject(
    outbox: State<'_, Arc<Outbox>>,
    store: State<'_, Arc<dyn Store>>,
    id: Uuid,
    labels: Option<Labels>,
) -> Result<(), PortError> {
    decide(&outbox, store.inner().as_ref(), inbox::reject(id), labels).await
}

async fn decide(
    outbox: &Outbox,
    store: &dyn Store,
    command: Command,
    labels: Option<Labels>,
) -> Result<(), PortError> {
    let result = outbox.confirm(&command).await;
    if let Some(labels) = labels
        && let Err(e) = store.save_labels(command.id, &labels).await
    {
        log::warn!("labels of homefund.{} not saved: {e}", command.action);
    }
    result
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
    let row = |rows: &Value, id: &str| list_rows(rows).iter().find(|row| row["id"] == id).cloned();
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
    // Its `id` and `kind` are `x-hidden`: never boxes to type over.
    Ok(registry.read().unwrap().card(Draft {
        command,
        labels,
        notes: Labels::new(),
    })?)
}

#[tauri::command]
pub async fn save_recipient(
    outbox: State<'_, Arc<Outbox>>,
    recipient: Value,
) -> Result<(), PortError> {
    outbox.confirm(&inbox::save_recipient(recipient)).await
}

/// RF-46: Nexus' own Inbox items, newest first.
#[tauri::command(async)]
pub fn inbox_notes(db: State<Arc<SqlCipherStore>>) -> Result<Vec<InboxNote>, PortError> {
    db.notes()
}

#[tauri::command(async)]
pub fn dismiss_inbox_note(db: State<Arc<SqlCipherStore>>, kind: String) -> Result<(), PortError> {
    db.dismiss_note(&kind)
}
