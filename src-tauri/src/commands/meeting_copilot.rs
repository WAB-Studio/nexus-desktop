//! The meeting copilot (RF-44): a live meeting's transcript and answers so far, and asking Claude about it.

use tauri::AppHandle;
use uuid::Uuid;

use crate::modules::meetings::copilot::board::Live;
use crate::modules::meetings::copilot::run;
use crate::ports::PortError;

/// `None` once the meeting no longer records.
#[tauri::command(async)]
pub fn meeting_live(app: AppHandle, id: Uuid) -> Option<Live> {
    run::live(&app, id)
}

/// The answer's id; it streams on `meeting-live`.
#[tauri::command(async)]
pub fn ask_meeting(app: AppHandle, id: Uuid, question: String) -> Result<u32, PortError> {
    run::ask(&app, id, question)
}
