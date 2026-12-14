//! RF-67: the log table in Settings › System, and the UI's journey: its views, clicks, commands and crashes.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::State;

use super::error::ErrorDto;
use crate::adapters::log_store::LogEntry;
use crate::adapters::store::SqlCipherStore;
use crate::log_table;

/// The most lines Settings shows.
const SHOWN: i64 = 500;
/// The most lines Copy journey takes.
const JOURNEY: i64 = 3000;
/// The most lines one batch from a window records: a runaway loop in a view can't flood the log.
const MAX_BATCH: usize = 200;

#[derive(Serialize)]
pub struct LogPage {
    entries: Vec<LogEntry>,
    /// Every area with lines, for the filter.
    areas: Vec<String>,
}

/// One line of a window's journey: a view, a click, a command and how long it took, a crash. Never what the person
/// typed: the UI sends names, ids, counts and durations.
#[derive(Deserialize)]
pub struct UiEvent {
    /// Unix ms, when it happened in the window.
    at: i64,
    /// `info`, `warn` or `error`.
    level: String,
    message: String,
}

/// The journey lines a window buffered (`ui/journey/journey.ts`), with the window's label. Never fails, so the UI never
/// has a failure of its own to record.
#[tauri::command(async)]
pub fn log_ui_events(window: tauri::Window, events: Vec<UiEvent>) {
    for event in events.iter().take(MAX_BATCH) {
        log_table::record_ui(window.label(), event.at, &event.level, &event.message);
    }
}

/// The journey Settings › System › Log copies: every line since `since` (Unix ms), oldest first.
#[tauri::command(async)]
pub fn log_journey(db: State<Arc<SqlCipherStore>>, since: i64) -> Result<Vec<LogEntry>, ErrorDto> {
    Ok(db.log_since(since, JOURNEY)?)
}

/// Newest first; `None` filters nothing.
#[tauri::command(async)]
pub fn log_entries(
    db: State<Arc<SqlCipherStore>>,
    level: Option<String>,
    area: Option<String>,
) -> Result<LogPage, ErrorDto> {
    Ok(LogPage {
        entries: db.log_entries(level.as_deref(), area.as_deref(), SHOWN)?,
        areas: db.log_areas()?,
    })
}

#[tauri::command(async)]
pub fn clear_log(db: State<Arc<SqlCipherStore>>) -> Result<(), ErrorDto> {
    Ok(db.clear_log()?)
}
