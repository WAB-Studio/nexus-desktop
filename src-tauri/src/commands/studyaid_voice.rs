//! studyAid's voice, for its view (RF-35).

use tauri::{AppHandle, State};

use crate::adapters::piper::voices::{Standing, Voice as PiperVoice};
use crate::adapters::studyaid::ApiRequest;
use crate::modules::studyaid::voice::{self, Said, Take, Voice, VoiceError};

/// For a dictation or a kept recording: which one is said when it stops. Answers once the microphone is recording.
#[tauri::command(async)]
pub fn studyaid_start_recording(app: AppHandle) -> Result<(), VoiceError> {
    voice::start(&app)
}

/// `language`: BCP-47, the one spoken; `prompt`: the package's for it, if it has one. After a failure of the server's,
/// again: what was recorded is still here.
#[tauri::command]
pub async fn studyaid_stop_recording(
    app: AppHandle,
    language: String,
    prompt: Option<String>,
) -> Result<Take, VoiceError> {
    voice::keep(&app, language, prompt).await
}

/// The text heard; the recording is dropped. After a `transcription` failure, again: it is still here.
#[tauri::command(async)]
pub fn studyaid_stop_dictation(
    voice: State<Voice>,
    language: String,
) -> Result<String, VoiceError> {
    voice.stop(&language)
}

/// `request`: what the server answers with something to say.
#[tauri::command]
pub async fn studyaid_say(app: AppHandle, request: ApiRequest) -> Result<Said, VoiceError> {
    voice::say(&app, request).await
}

/// `voices`: every one the student's languages have, in the order they should come.
#[tauri::command(async)]
pub fn studyaid_voices(app: AppHandle, voices: Vec<PiperVoice>) -> Standing {
    voice::ask(&app, voices)
}
