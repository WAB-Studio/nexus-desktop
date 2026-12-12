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

/// The person's "Yes" to downloading `model` (the bar's, or the one chosen in Settings); its progress comes as
/// `dictation-changed`.
#[tauri::command]
pub fn download_whisper_model(app: AppHandle, model: WhisperModel) {
    dictation::download_model(&app, model);
}

/// RF-06: Esc or × on the bar ends its voice session; a blur never does.
#[tauri::command]
pub fn cancel_dictation(app: AppHandle) {
    dictation::cancel(&app);
}

/// Stops the dictation model's download: its partial file is deleted and the last installed model stays chosen.
#[tauri::command]
pub fn cancel_whisper_model(app: AppHandle) {
    dictation::cancel_download(&app);
}

/// RF-58: Settings' GPU pack.
#[tauri::command]
pub fn whisper_gpu(app: AppHandle) -> dictation::gpu::GpuView {
    dictation::gpu::view(&app)
}

/// The person's opt-in: downloads the pack and its model, then dictation uses the GPU. Progress comes as
/// `whisper-gpu-changed`.
#[tauri::command]
pub fn download_whisper_gpu(app: AppHandle) {
    dictation::gpu::download(&app);
}

#[tauri::command]
pub fn cancel_whisper_gpu(app: AppHandle) {
    dictation::gpu::cancel(&app);
}

/// Back to the CPU, and the pack's folder deleted.
#[tauri::command]
pub fn remove_whisper_gpu(app: AppHandle) -> Result<(), String> {
    dictation::gpu::remove(&app)
}
