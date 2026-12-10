//! RF-54: the Inbox's words from the meetings: listed, accepted (saved to WordBook through the outbox, like any
//! confirmed card) or rejected.

use std::sync::Arc;

use tauri::State;
use uuid::Uuid;

use super::error::ErrorDto;
use super::modules::Registry;
use crate::core::outbox::Outbox;
use crate::modules::meetings::word_cards::{WordCard, WordCards};
use crate::modules::wordbook;
use crate::ports::PortError;

#[tauri::command]
pub fn word_cards_list(cards: State<'_, WordCards>) -> Vec<WordCard> {
    cards.list()
}

/// Sent now, like Enter on a card: an error comes back for Retry (RF-39), and the card stays.
#[tauri::command]
pub async fn word_card_accept(
    cards: State<'_, WordCards>,
    registry: State<'_, Registry>,
    outbox: State<'_, Arc<Outbox>>,
    meeting: Uuid,
    word: String,
) -> Result<(), ErrorDto> {
    let Some(card) = cards.find(meeting, &word) else {
        return Ok(());
    };
    let command = card.command();
    // WordBook on, and its schema, as for a card from the bar.
    {
        let registry = registry.read().unwrap();
        registry.enabled_module(wordbook::ID)?;
        registry.card(command.clone().into())?;
    }
    outbox.confirm(&command).await?;
    Ok(cards.take(meeting, &word)?)
}

#[tauri::command]
pub fn word_card_reject(
    cards: State<'_, WordCards>,
    meeting: Uuid,
    word: String,
) -> Result<(), PortError> {
    cards.take(meeting, &word)
}
