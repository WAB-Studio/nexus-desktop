//! The GPU pack in Settings › Dictation (RF-58): offered only on a PC with a Vulkan GPU (AMD, NVIDIA or Intel),
//! downloaded with its model on the person's request, removable. While it is on, dictation runs on the GPU and the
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
/// `large-v3-turbo` fits with room to spare from here up.
const TURBO_VRAM_MB: u64 = 6 * 1024;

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
    /// The GPU's name; `None` when there is nothing to offer (no Vulkan GPU, or a build without the pack).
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
    let detected = detect();
    let model = detected.as_ref().map(|(_, model)| *model);
    let model_here = model.is_some_and(|m| m.path(&dictation.models_dir).exists());
    let pack_here = pack::installed(&dictation.pack_dir);
    let enabled = dictation.gpu_enabled.load(Ordering::SeqCst);
    // The name the server's log gave once it ran; before that, Windows' name for the same card.
    let logged = dictation.gpu_name.lock().unwrap().clone();
    GpuView {
        gpu: logged.or(detected.map(|(name, _)| name)),
        size_mb: [
            (pack_here, pack::size_mb()),
            (model_here, model.map_or(0, WhisperModel::size_mb)),
        ]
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

/// The GPU and the model for it, when this build has a pack to offer.
#[cfg(windows)]
fn detect() -> Option<(String, WhisperModel)> {
    let gpu = crate::adapters::windows::gpu::best().filter(|_| pack::available())?;
    Some((gpu.name, model_for(gpu.vram_mb)?))
}

#[cfg(not(windows))]
fn detect() -> Option<(String, WhisperModel)> {
    None
}

/// `large-v3-turbo` from 6 GB of the GPU's own memory; below that, nothing. Measured on a Radeon iGPU (512 MB):
/// turbo took 33 s a phrase and even `small` 7.4 s, against 0.6 s for `small` on the CPU.
fn model_for(vram_mb: u64) -> Option<WhisperModel> {
    (vram_mb >= TURBO_VRAM_MB).then_some(WhisperModel::LargeV3Turbo)
}

/// On: the GPU when the pack and its model are here (its server starts on the first dictation). Off: the CPU with
/// the model chosen in Settings.
pub fn set_enabled(app: &AppHandle, enabled: bool) {
    let dictation = app.state::<Dictation>();
    dictation.gpu_enabled.store(enabled, Ordering::SeqCst);
    let model = enabled.then(detect).flatten().map(|(_, model)| model);
    let ready = model
        .filter(|m| pack::installed(&dictation.pack_dir) && m.path(&dictation.models_dir).exists());
    *dictation.gpu_model.lock().unwrap() = ready;
    let gpu = ready.map(|model| -> Arc<dyn SpeechToText> {
        Arc::new(ServerStt::new(
            dictation.pack_dir.join(pack::SERVER),
            model.path(&dictation.models_dir),
            dictation.gpu_name.clone(),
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
        let model = detect().map(|(_, model)| model);
        let result = tauri::async_runtime::block_on(async {
            let model = model.ok_or_else(|| PortError::Failed("no GPU to use".into()))?;
            if !pack::installed(&pack_dir) {
                pack::download(&pack_dir, progress, &cancel).await?;
            }
            if !model.path(&models_dir).exists() {
                tokio::select! {
                    result = model::download(model, &models_dir, progress) => result.map(drop),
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
                if let Some(model) = model {
                    let _ = std::fs::remove_file(model.path(&models_dir).with_extension("part"));
                }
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
