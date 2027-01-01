//! Qwen in Settings › Voice (RF-35): offered where the graphics card has room for it, downloaded on the person's request,
//! removable. Until then, when they choose Piper and when Qwen can't, Piper speaks (`adapters/speaking.rs`).

use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::voice::{Voice, tell_standing};
use crate::adapters::download::Update;
use crate::adapters::qwen::pack;
use crate::ports::PortError;
use crate::settings::{SettingsError, SettingsState};

/// Event with each `Update`, for Settings.
const CHANGED: &str = "studyaid-qwen-changed";
/// From here up a card has the 4.5 GB it needs free (`NEEDED_MB`) with Windows and a browser on it.
#[cfg(windows)]
const OFFERED_MB: u64 = 5_600;

/// What Settings shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QwenView {
    /// The card's name; `None` when this PC has none with room for it.
    gpu: Option<String>,
    /// The download still needed.
    size_mb: u64,
    installed: bool,
    /// The person did not choose Piper.
    chosen: bool,
    /// Why Piper speaks for the rest of the session.
    failure: Option<String>,
    /// The percent of the download under way.
    downloading: Option<u8>,
}

pub fn view(app: &AppHandle) -> QwenView {
    let voice = app.state::<Voice>();
    QwenView {
        gpu: card(),
        size_mb: pack::size_mb(&voice.qwen.dir),
        installed: pack::installed(&voice.qwen.dir),
        chosen: voice.qwen.chosen(),
        failure: voice.qwen.failure(),
        downloading: (voice.qwen.download.now()).then(|| voice.qwen.percent.load(Ordering::SeqCst)),
    }
}

#[cfg(windows)]
fn card() -> Option<String> {
    let gpu = crate::adapters::windows::gpu::best()?;
    (gpu.vram_mb >= OFFERED_MB).then_some(gpu.name)
}

#[cfg(not(windows))]
fn card() -> Option<String> {
    None
}

pub fn choose(app: &AppHandle, chosen: bool) -> Result<(), SettingsError> {
    app.state::<Voice>().qwen.choose(chosen);
    tell_standing(app);
    app.state::<SettingsState>()
        .update(|s| s.studyaid_piper = !chosen)
}

/// The person's opt-in: downloads what is missing, then it speaks.
pub fn download(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let qwen = app.state::<Voice>().qwen.clone();
        let Some(cancel) = qwen.download.start() else {
            return;
        };
        let progress = |percent| {
            qwen.percent.store(percent, Ordering::SeqCst);
            send(&app, Update::Downloading { percent });
        };
        progress(0);
        let result = pack::download(&qwen.dir, progress, &cancel).await;
        qwen.download.end();
        let result =
            result.and_then(|()| choose(&app, true).map_err(|e| PortError::Failed(e.to_string())));
        let update = match result {
            Ok(()) => Update::Ready,
            Err(_) if cancel.load(Ordering::SeqCst) => Update::Cancelled,
            Err(e) => Update::failed(&e),
        };
        send(&app, update);
    });
}

/// Its folder deleted, once what it says ends; Piper speaks.
pub fn remove(app: &AppHandle) -> Result<(), PortError> {
    let voice = app.state::<Voice>();
    voice.qwen.remove()?;
    tell_standing(app);
    Ok(())
}

fn send(app: &AppHandle, update: Update) {
    if let Update::Failed { detail, .. } = &update {
        log::warn!("studyAid's voice: Qwen not downloaded: {detail}");
    }
    if let Err(e) = app.emit(CHANGED, update) {
        log::warn!("studyAid's voice: Qwen's update not sent: {e}");
    }
}
