//! RF-44: the Inbox's meetings whose TimeLog project waits for the person.

use std::sync::Arc;

use tauri::State;
use uuid::Uuid;

use crate::core::outbox::Outbox;
use crate::modules::meetings::runtime::Root;
use crate::modules::meetings::time_entry::{Entry, Project};
use crate::modules::meetings::time_inbox;
use crate::ports::PortError;

/// Each waiting meeting offers its likelier projects first, then the rest of the person's TimeLog projects.
#[tauri::command]
pub async fn meeting_time_waiting(
    outbox: State<'_, Arc<Outbox>>,
    root: State<'_, Root>,
) -> Result<Vec<Entry>, PortError> {
    let mut waiting: Vec<Entry> = time_inbox::load(&root.0)
        .into_iter()
        .filter(|e| e.project.is_none())
        .collect();
    if waiting.is_empty() {
        return Ok(waiting);
    }
    let projects = time_inbox::projects(&outbox).await;
    for entry in &mut waiting {
        for project in &projects {
            if !entry.candidates.contains(project) {
                entry.candidates.push(project.clone());
            }
        }
    }
    Ok(waiting)
}

/// Sent while the person waits (RF-39): an error comes back for the Inbox to show with Retry.
#[tauri::command]
pub async fn meeting_time_file(
    outbox: State<'_, Arc<Outbox>>,
    root: State<'_, Root>,
    meeting: Uuid,
    project: Project,
) -> Result<(), PortError> {
    let entry = time_inbox::load(&root.0)
        .into_iter()
        .find(|e| e.meeting == meeting && e.project.is_none())
        .ok_or_else(|| PortError::Failed(format!("meeting {meeting} isn't waiting")))?;
    time_inbox::file(&root.0, &outbox, entry, project).await
}
