//! studyAid's voice, for its view (RF-35).

use tauri::{AppHandle, Manager, State};

use crate::adapters::piper::voices::Voice as PiperVoice;
use crate::adapters::studyaid::ApiRequest;
use crate::modules::studyaid::listening::{self, Take};
use crate::modules::studyaid::qwen::{self, QwenView};
use crate::modules::studyaid::voice::{self, Said, Voice, VoiceError, Voices};
use crate::ports::PortError;
use crate::settings::{SettingsError, SettingsState};

/// For a dictation or a kept recording: which one is said when it stops. Answers once the microphone is recording.
#[tauri::command(async)]
pub fn studyaid_start_recording(app: AppHandle) -> Result<(), VoiceError> {
    listening::start(&app)
}

/// `language`: BCP-47, the one spoken; `prompt`: the package's for it, if it has one. After a failure of the server's,
/// again: what was recorded is still here.
#[tauri::command]
pub async fn studyaid_stop_recording(
    app: AppHandle,
    language: String,
    prompt: Option<String>,
) -> Result<Take, VoiceError> {
    listening::keep(&app, language, prompt).await
}

/// The text heard; the recording is dropped. After a `transcription` failure, again: it is still here.
#[tauri::command]
pub async fn studyaid_stop_dictation(
    app: AppHandle,
    language: String,
) -> Result<String, VoiceError> {
    listening::write_down(&app, language).await
}

/// `request`: what the server answers with something to say.
#[tauri::command]
pub async fn studyaid_say(app: AppHandle, request: ApiRequest) -> Result<Said, VoiceError> {
    voice::say(&app, request).await
}

/// `voices`: every one the student's languages have, in the order they should come.
#[tauri::command(async)]
pub fn studyaid_voices(app: AppHandle, voices: Vec<PiperVoice>) -> Voices {
    voice::ask(&app, voices)
}

/// What is opened has things to hear: the voice is ready for the first.
#[tauri::command(async)]
pub fn studyaid_prepare_voice(app: AppHandle) {
    voice::with_qwen(&app, |qwen| qwen.prepare());
}

/// Settings: what this PC speaks with.
#[tauri::command(async)]
pub fn studyaid_qwen(app: AppHandle) -> QwenView {
    qwen::view(&app)
}

/// `chosen`: Qwen; else Piper.
#[tauri::command(async)]
pub fn choose_studyaid_qwen(app: AppHandle, chosen: bool) -> Result<(), SettingsError> {
    qwen::choose(&app, chosen)
}

/// `full`: on the processor, as fast as it can; else out of the student's way.
#[tauri::command(async)]
pub fn set_studyaid_qwen_full(app: AppHandle, full: bool) -> Result<(), SettingsError> {
    app.state::<Voice>().qwen.set_full(full);
    // The next sound starts it again.
    voice::with_qwen(&app, |qwen| qwen.rest());
    app.state::<SettingsState>()
        .update(|s| s.studyaid_qwen_full = full)
}

/// The person's opt-in: downloads Qwen, then it speaks. Progress comes as `studyaid-qwen-changed`.
#[tauri::command(async)]
pub fn download_studyaid_qwen(app: AppHandle) {
    qwen::download(&app);
}

#[tauri::command(async)]
pub fn cancel_studyaid_qwen(voice: State<Voice>) {
    voice.qwen.download.cancel();
}

#[tauri::command(async)]
pub fn remove_studyaid_qwen(app: AppHandle) -> Result<(), PortError> {
    qwen::remove(&app)
}
