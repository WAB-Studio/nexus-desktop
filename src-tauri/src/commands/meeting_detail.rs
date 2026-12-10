//! The meeting detail's commands beyond renaming, labels and deleting (`meetings.rs`): archive, the
//! summaries and the action items.

use std::sync::Arc;

use tauri::State;
use uuid::Uuid;

use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

/// MT's Archive / Unarchive: an archived meeting leaves the list until the list shows the archived ones.
#[tauri::command]
pub async fn archive_meeting(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    archived: bool,
) -> Result<(), PortError> {
    meetings.archive(id, archived)
}
