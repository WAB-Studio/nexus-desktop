//! studyAid's microphone, what the student said until the server has it, the voices on this PC and lending it, for its view
//! and Settings (RF-35).

use std::sync::Arc;

use serde_json::Value;
use tauri::ipc::{Channel, InvokeBody, InvokeResponseBody, Request};
use tauri::{AppHandle, Manager, State};

use crate::adapters::studyaid::StudyAidError;
use crate::modules::studyaid::microphone::MicrophoneError;
use crate::modules::studyaid::qwen::{self, QwenView};
use crate::modules::studyaid::recordings;
use crate::modules::studyaid::voice::{self, Coming, Voice};
use crate::modules::studyaid::worker::Worker;
use crate::ports::PortError;
use crate::settings::{SettingsError, SettingsState};

/// Answers once the microphone gives sound. `take` gets its samples, 16 bits at 16 kHz, and nothing once it ends.
#[tauri::command(async)]
pub fn studyaid_open_microphone(
    voice: State<Arc<Voice>>,
    take: Channel<InvokeResponseBody>,
) -> Result<(), MicrophoneError> {
    let take = move |samples| {
        // When the page is gone it closes too.
        let _ = take.send(InvokeResponseBody::Raw(samples));
    };
    voice.microphone.open(Box::new(take))
}

#[tauri::command(async)]
pub fn studyaid_close_microphone(voice: State<Arc<Voice>>) {
    voice.microphone.close();
}

/// What was said and is not where it goes, of this account.
#[tauri::command(async)]
pub fn studyaid_recordings(app: AppHandle) -> Result<Vec<Value>, StudyAidError> {
    recordings::all(&app)
}

/// The body is its last block so far, or nothing; the header `recording`, what it is (`Recording`, `platform.ts`).
#[tauri::command(async)]
pub fn studyaid_keep_recording(app: AppHandle, request: Request) -> Result<(), StudyAidError> {
    let about = request.headers().get("recording");
    let about = about.and_then(|about| serde_json::from_slice(about.as_bytes()).ok());
    let (Some(about), InvokeBody::Raw(wav)) = (about, request.body()) else {
        return Err(StudyAidError::Failed);
    };
    recordings::keep(&app, &about, wav)
}

/// `path`: where the server takes it. One that is not here is already there.
#[tauri::command]
pub async fn studyaid_send_block(
    app: AppHandle,
    recording: String,
    block: u32,
    path: String,
) -> Result<(), StudyAidError> {
    recordings::send(&app, &recording, block, &path).await
}

#[tauri::command(async)]
pub fn studyaid_drop_recording(app: AppHandle, recording: String) -> Result<(), StudyAidError> {
    recordings::forget(&app, &recording)
}

/// The voices and the model on their way to this PC.
#[tauri::command(async)]
pub fn studyaid_coming(app: AppHandle) -> Coming {
    voice::coming(&app)
}

/// The voices that did not come, again.
#[tauri::command(async)]
pub fn studyaid_fetch_voices(app: AppHandle) {
    voice::fetch(&app);
}

/// A code that lends this PC (`LendingCode`, `app/shared/lending.ts`).
#[tauri::command]
pub async fn studyaid_lending_code(worker: State<'_, Arc<Worker>>) -> Result<Value, StudyAidError> {
    worker.lending_code().await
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
    app.state::<Arc<Voice>>().qwen.set_full(full);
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
pub fn cancel_studyaid_qwen(voice: State<Arc<Voice>>) {
    voice.qwen.download.cancel();
}

#[tauri::command(async)]
pub fn remove_studyaid_qwen(app: AppHandle) -> Result<(), PortError> {
    qwen::remove(&app)
}
