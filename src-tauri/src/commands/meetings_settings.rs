//! Meetings' settings pages and search, as Meeting Transcriber has them: terminology corrections.

use std::sync::Arc;

use tauri::State;
use uuid::Uuid;

use crate::modules::meetings::corrections::Correction;
use crate::ports::PortError;
use crate::ports::meeting_library::MeetingLibrary;

#[tauri::command]
pub async fn meeting_corrections(
    library: State<'_, Arc<dyn MeetingLibrary>>,
) -> Result<Vec<Correction>, PortError> {
    library.corrections()
}

/// Adds a correction, or changes the one with its id. Applied when meetings are read, never saved into them.
#[tauri::command]
pub async fn save_meeting_correction(
    library: State<'_, Arc<dyn MeetingLibrary>>,
    correction: Correction,
) -> Result<(), PortError> {
    if correction.wrong.trim().is_empty() || correction.right.trim().is_empty() {
        return Err(PortError::Failed("a correction needs both texts".into()));
    }
    library.save_correction(&correction)
}

#[tauri::command]
pub async fn delete_meeting_correction(
    library: State<'_, Arc<dyn MeetingLibrary>>,
    id: Uuid,
) -> Result<(), PortError> {
    library.delete_correction(id)
}
