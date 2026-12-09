use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::modules::meetings::runtime::{self, MeetingsState};
use crate::modules::meetings::service::{Answer, MeetingError, Prompt};

#[tauri::command]
pub fn meeting_prompts(app: AppHandle) -> Vec<Prompt> {
    app.state::<MeetingsState>().lock().unwrap().prompts()
}

/// Async so closing the prompt window doesn't block the main thread (a Windows deadlock).
#[tauri::command]
pub async fn answer_meeting_prompt(
    app: AppHandle,
    id: Uuid,
    answer: Answer,
) -> Result<(), MeetingError> {
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .answer(id, answer)?;
    let _ = runtime::refresh(&app);
    Ok(())
}
