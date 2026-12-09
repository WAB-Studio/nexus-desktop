use tauri::AppHandle;

use crate::adapters::whisper::model::WhisperModel;
use crate::dictation;

/// Settings (T12) calls it with `"small"`, `"medium"` or `"large-v3-turbo"` (RF-40).
#[tauri::command]
pub fn set_whisper_model(app: AppHandle, model: WhisperModel) {
    dictation::set_model(&app, model);
}
