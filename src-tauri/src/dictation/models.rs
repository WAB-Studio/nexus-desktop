//! Dictation's Whisper models (RF-06, RF-40): the one chosen in Settings, their list, and their downloads, which only
//! start on the person's "Yes" and can be cancelled.

use std::mem;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::{Dictation, DictationError, Phase, Update, send};
use crate::adapters::whisper::model::{self, WhisperModel};
use crate::ports::PortError;
use crate::settings::SettingsState;

/// Settings (RF-40): studyAid's dictation uses `model`, downloading it if needed; the bar's always uses `small`.
pub fn set_model(app: &AppHandle, model: WhisperModel) {
    let dictation = app.state::<Dictation>();
    let previous = mem::replace(&mut *dictation.model.lock().unwrap(), model);
    if previous.path(&dictation.models_dir).exists() {
        *dictation.installed.lock().unwrap() = Some(previous);
    }
    dictation
        .cpu
        .set_model(dictation.cpu_model().path(&dictation.models_dir));
}

/// The person's "Yes" to downloading `model` (the bar's for its dictation, Settings' for the chosen one): never
/// without it.
pub fn download_model(app: &AppHandle, model: WhisperModel) {
    let dictation = app.state::<Dictation>();
    let mut phase = dictation.phase.lock().unwrap();
    if !matches!(*phase, Phase::Idle) || model.path(&dictation.models_dir).exists() {
        return;
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *phase = Phase::Downloading(cancel.clone());
    download(app, model, dictation.models_dir.clone(), cancel);
}

/// Stops the model download, if one runs; it ends as `Cancelled`.
pub fn cancel_download(app: &AppHandle) {
    if let Phase::Downloading(cancel) = &*app.state::<Dictation>().phase.lock().unwrap() {
        cancel.store(true, Ordering::SeqCst);
    }
}

/// After a cancelled download, a chosen model that isn't on this PC gives way to the last chosen one that is (or
/// any that is), in Settings too.
fn back_to_installed(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let dir = &dictation.models_dir;
    if dictation.model.lock().unwrap().path(dir).exists() {
        return;
    }
    let remembered = *dictation.installed.lock().unwrap();
    let Some(model) = remembered.filter(|m| m.path(dir).exists()).or_else(|| {
        model::MODELS
            .iter()
            .filter_map(|name| WhisperModel::from_name(name))
            .find(|m| m.path(dir).exists())
    }) else {
        return;
    };
    set_model(app, model);
    if let Err(e) = app
        .state::<SettingsState>()
        .update(|s| s.whisper_model = Some(model.name().into()))
    {
        log::warn!("whisper model not saved: {e}");
    }
}

/// Settings' list (RF-40): each model with its size, whether it is already on this PC and whether it is slow there.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    name: &'static str,
    size_mb: u64,
    downloaded: bool,
    slow: bool,
}

pub fn models(app: &AppHandle) -> Vec<ModelInfo> {
    let dir = &app.state::<Dictation>().models_dir;
    model::MODELS
        .iter()
        .filter_map(|name| WhisperModel::from_name(name))
        .map(|m| ModelInfo {
            name: m.name(),
            size_mb: m.size_mb(),
            downloaded: m.path(dir).exists(),
            slow: m.slow(),
        })
        .collect()
}

fn download(app: &AppHandle, model: WhisperModel, dir: PathBuf, cancel: Arc<AtomicBool>) {
    let app = app.clone();
    thread::spawn(move || {
        let progress = |percent| send(&app, Update::Downloading { percent });
        let result =
            tauri::async_runtime::block_on(model::download(model, &dir, progress, &cancel));
        *app.state::<Dictation>().phase.lock().unwrap() = Phase::Idle;
        send(
            &app,
            match result {
                Ok(_) => Update::Ready,
                Err(_) if cancel.load(Ordering::SeqCst) => {
                    back_to_installed(&app);
                    Update::Cancelled
                }
                Err(PortError::Unavailable(e)) => Update::Failed {
                    error: DictationError::Download(e),
                },
                Err(e) => Update::Failed {
                    error: DictationError::DownloadFailed(e.to_string()),
                },
            },
        );
    });
}
