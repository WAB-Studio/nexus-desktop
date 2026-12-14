//! RF-62: Home's reminders card, and the address other Claude apps connect to.

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use uuid::Uuid;

use crate::core::reminders::Reminders;
use crate::modules::meetings::mcp;
use crate::ports::reminders::Reminder;
use crate::ports::{PortError, SecretStore};

#[tauri::command(async)]
pub fn upcoming_reminders(reminders: State<Arc<Reminders>>) -> Result<Vec<Reminder>, PortError> {
    reminders.upcoming()
}

#[tauri::command(async)]
pub fn cancel_upcoming_reminder(
    reminders: State<Arc<Reminders>>,
    id: Uuid,
) -> Result<(), PortError> {
    log::info!("reminder {id}: cancelled");
    reminders.cancel(id)
}

/// `at_ms`: the new time, Unix ms.
#[tauri::command(async)]
pub fn move_reminder(
    reminders: State<Arc<Reminders>>,
    id: Uuid,
    at_ms: i64,
) -> Result<(), PortError> {
    log::info!("reminder {id}: moved");
    reminders.move_to(id, at_ms).map(|_| ())
}

#[derive(Serialize)]
pub struct LocalMcpView {
    url: String,
    key: String,
}

/// Nexus's local MCP: its address and key, for `claude mcp add`.
#[tauri::command(async)]
pub fn local_mcp(secrets: State<Arc<dyn SecretStore>>) -> Result<LocalMcpView, PortError> {
    Ok(LocalMcpView {
        url: format!("http://127.0.0.1:{}/mcp", mcp::PORT),
        key: mcp::key(secrets.inner().as_ref())?,
    })
}
