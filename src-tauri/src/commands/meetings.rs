use std::sync::Arc;

use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::adapters::deepgram;
use crate::modules::meetings::live::Caption;
use crate::modules::meetings::runtime::{self, CaptionsState, MeetingsState};
use crate::modules::meetings::service::{Answer, MeetingError, Prompt};
use crate::ports::{PortError, SecretStore};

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

/// RF-31: the Discord server confirmed or corrected when the call ended.
#[tauri::command]
pub async fn answer_meeting_server(
    app: AppHandle,
    id: Uuid,
    server: String,
) -> Result<(), MeetingError> {
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .answer_server(id, &server)?;
    let _ = runtime::refresh(&app);
    Ok(())
}

/// RF-30: what the live view shows now.
#[tauri::command]
pub fn meeting_captions(captions: State<'_, CaptionsState>) -> Vec<Caption> {
    captions.lock().unwrap().clone()
}

/// The Deepgram key, kept only in the credential store (RNF-05); empty removes it.
#[tauri::command]
pub fn set_deepgram_key(
    secrets: State<'_, Arc<dyn SecretStore>>,
    key: String,
) -> Result<(), PortError> {
    match key.trim() {
        "" => secrets.delete(deepgram::KEY),
        key => secrets.set(deepgram::KEY, key),
    }
}
