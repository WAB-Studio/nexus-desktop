use tauri::{AppHandle, State};

use crate::adapters::whisper::model::WhisperModel;
use crate::dictation;
use crate::settings::{SettingsError, SettingsState};

/// Settings: `"small"`, `"medium"` or `"large-v3-turbo"`, kept for the next start (RF-40).
#[tauri::command]
pub fn set_whisper_model(
    app: AppHandle,
    state: State<SettingsState>,
    model: WhisperModel,
) -> Result<(), SettingsError> {
    dictation::set_model(&app, model);
    state.update(|s| s.whisper_model = Some(model.name().into()))
}

/// The bar's "Yes" to downloading the dictation model; its progress comes as `dictation-changed`.
#[tauri::command]
pub fn download_whisper_model(app: AppHandle) {
    dictation::download_model(&app);
}
