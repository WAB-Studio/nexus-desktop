//! RF-67: the log table in Settings › System, and the UI's failed commands, which reach it through the `log` facade.

use std::sync::Arc;

use serde::Serialize;
use tauri::State;

use super::error::ErrorDto;
use crate::adapters::log_store::LogEntry;
use crate::adapters::store::SqlCipherStore;

/// The most lines Settings shows.
const SHOWN: i64 = 500;

#[derive(Serialize)]
pub struct LogPage {
    entries: Vec<LogEntry>,
    /// Every area with lines, for the filter.
    areas: Vec<String>,
}

/// A command that failed in the UI (`ui/api/invoke.ts`): its name and its error, never its arguments. Never fails,
/// so the UI never has a failure of its own to record.
#[tauri::command]
pub fn log_ui_error(command: String, code: String, detail: Option<String>) {
    match detail {
        Some(detail) => log::warn!(target: "nexus_lib::ui", "{command} failed: {code}: {detail}"),
        None => log::warn!(target: "nexus_lib::ui", "{command} failed: {code}"),
    }
}

/// Newest first; `None` filters nothing.
#[tauri::command]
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

#[tauri::command]
pub fn clear_log(db: State<Arc<SqlCipherStore>>) -> Result<(), ErrorDto> {
    Ok(db.clear_log()?)
}
