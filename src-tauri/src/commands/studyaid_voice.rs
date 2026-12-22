//! studyAid's voice, for its view (RF-35).

use tauri::{AppHandle, Manager, State};

use crate::adapters::studyaid::ApiRequest;
use crate::modules::studyaid::voice::{self, Said, Take, Voice, VoiceError};

/// For a dictation or a kept recording: which one is said when it stops.
#[tauri::command(async)]
pub fn studyaid_start_recording(voice: State<Voice>) {
    voice.start();
}

/// `language`: BCP-47, the one spoken.
#[tauri::command]
pub async fn studyaid_stop_recording(app: AppHandle, language: String) -> Result<Take, VoiceError> {
    voice::keep(&app, language).await
}

/// The text heard; the recording is dropped.
#[tauri::command]
pub async fn studyaid_stop_dictation(
    app: AppHandle,
    language: String,
) -> Result<String, VoiceError> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Voice>().stop(&language))
        .await
        .map_err(|e| VoiceError::Transcription(e.to_string()))?
}

#[tauri::command(async)]
pub fn studyaid_cancel_recording(voice: State<Voice>) {
    voice.cancel();
}

/// `request`: what the server answers with something to say.
#[tauri::command]
pub async fn studyaid_say(app: AppHandle, request: ApiRequest) -> Result<Said, VoiceError> {
    voice::say(&app, request).await
}
