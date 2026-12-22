//! Nexus's Whisper models (RF-06, RF-40): the one chosen in Settings, their list, and their downloads, which only start on
//! the person's "Yes", can be cancelled and hold nothing back: a dictation goes on meanwhile.

use std::mem;
use std::sync::atomic::Ordering;
use std::thread;

use serde::Serialize;
use tauri::{AppHandle, Emitter, EventTarget, Manager};

use super::{DICTATION_CHANGED, Dictation, DictationError, Phase, Update};
use crate::adapters::whisper::model::{self, DEFAULT_MODEL, WhisperModel};
use crate::ports::PortError;
use crate::settings::{self, SettingsState};

/// Whether studyAid can listen now.
pub enum Local {
    Here,
    Downloading,
    Missing,
}

pub fn local_model(app: &AppHandle) -> Local {
    let dictation = app.state::<Dictation>();
    let needed = dictation.cpu_model().path(&dictation.models_dir);
    match (needed.exists(), dictation.model_download.now()) {
        (true, _) => Local::Here,
        (_, true) => Local::Downloading,
        _ => Local::Missing,
    }
}

/// Settings (RF-40): studyAid listens with `model`, once it is here.
pub fn set_model(app: &AppHandle, model: WhisperModel) {
    let dictation = app.state::<Dictation>();
    let previous = mem::replace(&mut *dictation.model.lock().unwrap(), model);
    if previous.path(&dictation.models_dir).exists() {
        *dictation.installed.lock().unwrap() = Some(previous);
    }
    dictation.settle_model();
}

/// The person's "Yes" to downloading `model` (the bar's for its dictation, Settings' for the chosen one): never
/// without it.
pub fn download_model(app: &AppHandle, model: WhisperModel) {
    let dictation = app.state::<Dictation>();
    if model.path(&dictation.models_dir).exists() {
        return;
    }
    let Some(cancel) = dictation.model_download.start() else {
        return;
    };
    let app = app.clone();
    thread::spawn(move || {
        let dictation = app.state::<Dictation>();
        let progress = |percent| tell(&app, Update::Downloading { percent });
        let result = tauri::async_runtime::block_on(model::download(
            model,
            &dictation.models_dir,
            progress,
            &cancel,
        ));
        dictation.model_download.end();
        dictation.settle_model();
        let update = match result {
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
        };
        tell(&app, update);
    });
}

/// Someone who chose a model and has none on this PC: its download was cut or failed, and their "Yes" still stands.
pub(super) fn resume_download(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let chosen = app.state::<SettingsState>().get().whisper_model;
    let none = !dictation.cpu_model().path(&dictation.models_dir).exists();
    if let Some(model) = chosen.as_deref().and_then(WhisperModel::from_name)
        && none
        && settings::consented(app)
    {
        download_model(app, model);
    }
}

/// A download goes to every window, but not to the one someone is dictating into: it shows their words.
fn tell(app: &AppHandle, update: Update) {
    if let Update::Failed { error } = &update {
        log::warn!("whisper model: {error}");
    }
    let dictation = app.state::<Dictation>();
    let dictating = match *dictation.phase.lock().unwrap() {
        Phase::Idle => None,
        Phase::Recording(_) | Phase::Transcribing(_) => Some(*dictation.owner.lock().unwrap()),
    };
    let sent = app.emit_filter(DICTATION_CHANGED, update, |target| {
        !matches!(target, EventTarget::AnyLabel { label } if Some(label.as_str()) == dictating)
    });
    if let Err(e) = sent {
        log::warn!("dictation update not sent: {e}");
    }
}

/// Stops the model download, if one runs; it ends as `Cancelled`.
pub fn cancel_download(app: &AppHandle) {
    app.state::<Dictation>().model_download.cancel();
}

/// After a cancelled download, a chosen model that isn't on this PC gives way to the last chosen one that is (or
/// any that is), in Settings too; with none, none is chosen.
fn back_to_installed(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let dir = &dictation.models_dir;
    if dictation.model.lock().unwrap().path(dir).exists() {
        return;
    }
    let remembered = *dictation.installed.lock().unwrap();
    let here = Some(dictation.here(remembered.as_slice())).filter(|m| m.path(dir).exists());
    set_model(app, here.unwrap_or(DEFAULT_MODEL));
    if let Err(e) = app
        .state::<SettingsState>()
        .update(|s| s.whisper_model = here.map(|model| model.name().into()))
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
        .into_iter()
        .map(|m| ModelInfo {
            name: m.name(),
            size_mb: m.size_mb(),
            downloaded: m.path(dir).exists(),
            slow: m.slow(),
        })
        .collect()
}
