//! Granted only to studyAid's webview (capabilities/studyaid.json): its page's voice (RF-35).

use tauri::{AppHandle, Manager, State};

use crate::modules::studyaid::voice::{Voice, VoiceError};

#[tauri::command]
pub fn studyaid_start_dictation(app: AppHandle, voice: State<Voice>) {
    // RF-44: the microphone stays off in private mode; the stop then finds nothing recorded.
    if !crate::private_mode::is_on(&app) {
        voice.start();
    }
}

/// The text heard in `language` (BCP-47); none drops the recording.
#[tauri::command]
pub async fn studyaid_stop_dictation(
    app: AppHandle,
    language: Option<String>,
) -> Result<String, VoiceError> {
    let Some(language) = language else {
        app.state::<Voice>().cancel();
        return Ok(String::new());
    };
    tauri::async_runtime::spawn_blocking(move || app.state::<Voice>().stop(&language))
        .await
        .map_err(|e| VoiceError::Transcription(e.to_string()))?
}
