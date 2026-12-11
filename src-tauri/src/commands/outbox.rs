use std::error::Error;
use std::fs;
use std::sync::Arc;

use tauri::{App, Manager, State};

use super::error::ErrorDto;
use super::modules::Registry;
use crate::adapters::store::SqlCipherStore;
use crate::core::card_check::{self, CardState};
use crate::core::command::{Card, Command, Labels};
use crate::core::module::FieldFormat;
use crate::core::options::field_options;
use crate::core::outbox::{HistoryEntry, Outbox, warnings};
use crate::core::registry::CommandError;
use crate::ports::{PortError, SecretStore, Store};
use crate::testing::TestMcp;

const DB_TRIES: u32 = 10;
const DB_RETRY: std::time::Duration = std::time::Duration::from_millis(300);

/// Enter or Retry on a card (RF-39): sends it now and waits for the app. `unavailable` (the app didn't answer) and
/// `failed` (the app refused it, with its reason) reach the bar, which keeps the card open. Saved, it answers the app's
/// warnings on what it wrote (RF-11), empty when none or already sent.
#[tauri::command]
pub async fn confirm(
    registry: State<'_, Registry>,
    outbox: State<'_, Arc<Outbox>>,
    test: State<'_, TestMcp>,
    store: State<'_, Arc<dyn Store>>,
    command: Command,
    labels: Option<Labels>,
) -> Result<Vec<String>, ErrorDto> {
    // One line per failure, naming the action, never its payload (RNF-11; `logging` redacts it again).
    let action = format!("{}.{}", command.module, command.action);
    // The card may have been edited by hand after it was validated.
    let checked = registry.read().unwrap().card(command.clone().into());
    let card = match checked {
        // A required field still empty (never a placeholder Claude made up): nothing is sent.
        Ok(card) if !card.missing.is_empty() => {
            let missing = card.missing.join(", ");
            log::warn!("confirm {action} refused: missing {missing}");
            return Err(CommandError::InvalidPayload(format!("/{missing}: missing")).into());
        }
        Ok(card) if !card.out_of_range.is_empty() => {
            let paths = card.out_of_range.join(", ");
            log::warn!("confirm {action} refused: out of range {paths}");
            return Err(CommandError::InvalidPayload(format!("{paths}: out of range")).into());
        }
        Ok(card) => card,
        Err(e) => {
            log::warn!("confirm {action} refused: {e}");
            return Err(e.into());
        }
    };
    let result = match unknown_id(&registry, &outbox, store.inner().as_ref(), &card).await {
        Ok(currencies) => {
            let state = CardState {
                command: command.clone(),
                labels: labels.clone().unwrap_or_default(),
                missing: Vec::new(),
                currencies,
            };
            if let Some(reason) = card_check::confirm_refusal(&state) {
                log::warn!("confirm {action} refused: {reason}");
                return Err(CommandError::InvalidPayload(reason).into());
            }
            outbox.confirm_answer(&command).await
        }
        Err(e) => Err(e),
    };
    // RNF-09: a label on a secret's field (Claude's slip) would put the value in the history.
    let labels = labels.map(|mut labels| {
        labels.retain(|path, _| {
            card.formats.get(path.trim_start_matches('/')) != Some(&FieldFormat::Secret)
        });
        labels
    });
    if let Some(labels) = labels
        && let Err(e) = store.save_labels(command.id, &labels).await
    {
        log::warn!("labels of {action} not saved: {e}");
    }
    if let Err(e) = &result {
        log::warn!("confirm {action} failed: {e}");
    }
    if let Err(PortError::Unavailable(_)) = result {
        test.notices.bar("module_unavailable");
    }
    Ok(result?.as_ref().map(warnings).unwrap_or_default())
}

/// An id picked from a list must be one of the list: a card made while the app was down can carry Claude's guess
/// ("tarjeta"), which must never reach the app (RF-10). Unread lists fail like the app would (`unavailable`).
/// A retry keeps the ids already checked on its first try: an Inbox delivery the app took before its answer was
/// lost has left `list_inbox`, and resending the same command is harmless.
/// Returns the currency of each account it checked, by JSON Pointer, for the currency rule (R4-14).
async fn unknown_id(
    registry: &Registry,
    outbox: &Outbox,
    store: &dyn Store,
    card: &Card,
) -> Result<Labels, PortError> {
    let mut currencies = Labels::new();
    let Some(connector) = outbox.connector(&card.command.module) else {
        return Ok(currencies);
    };
    let tried = store
        .history()
        .await?
        .into_iter()
        .find(|entry| entry.command.id == card.command.id)
        .map(|entry| entry.command.payload);
    // Every top-level field, the hidden ones (an Inbox delivery's id) too.
    for (name, value) in card.command.payload.as_object().into_iter().flatten() {
        let (Some(FieldFormat::Options { .. }), Some(id)) =
            (card.formats.get(name), value.as_str())
        else {
            continue;
        };
        if tried
            .as_ref()
            .is_some_and(|payload| payload.get(name) == Some(value))
        {
            continue;
        }
        let options =
            field_options(registry, connector.as_ref(), &card.command.action, name).await?;
        // An empty list is one this side couldn't read as a list: the app checks the id itself.
        let picked = options.iter().find(|option| option.id == id);
        if !options.is_empty() && picked.is_none() {
            return Err(PortError::Failed(format!(
                "\"{id}\" isn't one of its {name}; pick one from the list"
            )));
        }
        if let Some(currency) = picked.and_then(|option| option.currency.clone()) {
            currencies.insert(format!("/{name}"), currency);
        }
    }
    Ok(currencies)
}

#[tauri::command]
pub async fn history(store: State<'_, Arc<dyn Store>>) -> Result<Vec<HistoryEntry>, ErrorDto> {
    Ok(store.history().await?)
}

/// Opens the encrypted store. Without the store Nexus does not start:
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
    app.manage(Arc::new(Outbox::new(store.clone())));
    app.manage(store);
    Ok(())
}
