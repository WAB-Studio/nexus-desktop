//! The NVIDIA GPU pack in Settings › Dictation (RF-58): offered only on a PC with an NVIDIA GPU, downloaded with its
//! model on the person's request, removable. While it is on, dictation runs `large-v3-turbo` on the GPU and the
//! CPU waits with `small` in case the GPU fails.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::Dictation;
use crate::adapters::whisper::model::{self, WhisperModel};
use crate::adapters::whisper::pack;
use crate::adapters::whisper::server::ServerStt;
use crate::ports::PortError;
use crate::ports::speech::SpeechToText;
use crate::settings::SettingsState;

/// Event with each `Update`, for Settings.
pub const GPU_CHANGED: &str = "whisper-gpu-changed";
/// The model the pack runs.
pub const MODEL: WhisperModel = WhisperModel::LargeV3Turbo;

#[derive(Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
enum Update {
    Downloading { percent: u8 },
    Ready,
    Cancelled,
    Failed { detail: String },
}

/// What Settings shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuView {
    /// The NVIDIA GPU's name; `None` on a PC without one.
    gpu: Option<String>,
    /// The download still needed: the pack, plus the model if it isn't here.
    size_mb: u64,
    installed: bool,
    enabled: bool,
    /// On and working: dictation runs on the GPU.
    active: bool,
    /// Why it fell back to the CPU this session.
    failure: Option<String>,
    /// The model the next dictation uses.
    model: &'static str,
    downloading: bool,
}

pub fn view(app: &AppHandle) -> GpuView {
    let dictation = app.state::<Dictation>();
    let model_here = MODEL.path(&dictation.models_dir).exists();
    let pack_here = pack::installed(&dictation.pack_dir);
    let enabled = dictation.gpu_enabled.load(Ordering::SeqCst);
    GpuView {
        gpu: nvidia(),
        size_mb: [(pack_here, pack::size_mb()), (model_here, MODEL.size_mb())]
            .iter()
            .filter(|(here, _)| !here)
            .map(|(_, size)| size)
            .sum(),
        installed: pack_here && model_here,
        enabled,
        active: enabled && dictation.engine.on_gpu(),
        failure: dictation.engine.failure(),
        model: dictation.current_model().name(),
        downloading: dictation.gpu_download.lock().unwrap().is_some(),
    }
}

fn installed(dictation: &Dictation) -> bool {
    pack::installed(&dictation.pack_dir) && MODEL.path(&dictation.models_dir).exists()
}

#[cfg(windows)]
fn nvidia() -> Option<String> {
    crate::adapters::windows::gpu::nvidia()
}

#[cfg(not(windows))]
fn nvidia() -> Option<String> {
    None
}

/// On: the GPU when the pack and its model are here (its server starts on the first dictation). Off: the CPU with
/// the model chosen in Settings.
pub fn set_enabled(app: &AppHandle, enabled: bool) {
    let dictation = app.state::<Dictation>();
    dictation.gpu_enabled.store(enabled, Ordering::SeqCst);
    let gpu = (enabled && installed(&dictation)).then(|| -> Arc<dyn SpeechToText> {
        Arc::new(ServerStt::new(
            dictation.pack_dir.join(pack::SERVER),
            MODEL.path(&dictation.models_dir),
        ))
    });
    dictation.engine.set_gpu(gpu);
    let cpu = dictation.cpu_model();
    dictation.cpu.set_model(cpu.path(&dictation.models_dir));
}

/// The person's opt-in: downloads what is missing (the pack, then the model), then turns it on.
pub fn download(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut running = dictation.gpu_download.lock().unwrap();
        if running.is_some() {
            return;
        }
        *running = Some(cancel.clone());
    }
    let (app, pack_dir, models_dir) = (
        app.clone(),
        dictation.pack_dir.clone(),
        dictation.models_dir.clone(),
    );
    thread::spawn(move || {
        let progress = |percent| send(&app, Update::Downloading { percent });
        let result = tauri::async_runtime::block_on(async {
            if !pack::installed(&pack_dir) {
                pack::download(&pack_dir, progress, &cancel).await?;
            }
            if !MODEL.path(&models_dir).exists() {
                tokio::select! {
                    result = model::download(MODEL, &models_dir, progress) => result.map(drop),
                    () = cancelled(&cancel) => Err(PortError::Failed("cancelled".into())),
                }?;
            }
            Ok::<_, PortError>(())
        });
        app.state::<Dictation>().gpu_download.lock().unwrap().take();
        let update = match result {
            Ok(()) => match app
                .state::<SettingsState>()
                .update(|s| s.whisper_gpu = true)
            {
                Ok(()) => {
                    set_enabled(&app, true);
                    Update::Ready
                }
                Err(e) => Update::Failed {
                    detail: e.to_string(),
                },
            },
            Err(_) if cancel.load(Ordering::SeqCst) => {
                // A model download stopped half way leaves its `.part`; the pack's own is already gone.
                let _ = std::fs::remove_file(MODEL.path(&models_dir).with_extension("part"));
                Update::Cancelled
            }
            Err(e) => Update::Failed {
                detail: e.to_string(),
            },
        };
        send(&app, update);
    });
}

async fn cancelled(cancel: &AtomicBool) {
    while !cancel.load(Ordering::SeqCst) {
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
}

pub fn cancel(app: &AppHandle) {
    if let Some(cancel) = &*app.state::<Dictation>().gpu_download.lock().unwrap() {
        cancel.store(true, Ordering::SeqCst);
    }
}

/// Off, and the pack's folder deleted; the model stays, as Settings lists it with the others.
pub fn remove(app: &AppHandle) -> Result<(), String> {
    set_enabled(app, false);
    app.state::<SettingsState>()
        .update(|s| s.whisper_gpu = false)
        .map_err(|e| e.to_string())?;
    pack::remove(&app.state::<Dictation>().pack_dir).map_err(|e| e.to_string())
}

fn send(app: &AppHandle, update: Update) {
    if let Update::Failed { detail } = &update {
        log::warn!("GPU pack download failed: {detail}");
    }
    if let Err(e) = app.emit(GPU_CHANGED, update) {
        log::warn!("GPU pack update not sent: {e}");
    }
}
