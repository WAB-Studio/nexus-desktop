//! Hey Nexus in Settings › Voice (RF-55): training takes of the person's voice, importing recordings made with the recorder
//! script, retraining the verifier and forgetting it all. Every clip stays in the encrypted store on this PC.

use std::path::Path;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use super::error::ErrorDto;
use crate::adapters::windows::audio_capture::WasapiCapture;
use crate::ports::PortError;
use crate::ports::wake::{Counts, Label, Source};
use crate::wake::Wake;
use crate::wake::personal::CLIP;
use crate::wake::takes::{TakeResult, WORD_SECONDS};

/// Event with a recording take's level, `{ db }`, about every 30 ms.
pub const TAKE_LEVEL: &str = "wake-take-level";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainingState {
    /// Word takes recorded or imported, to resume at "37 of 150".
    positive: usize,
    negative: usize,
    room_seconds: usize,
    /// Every clip kept, detections included.
    examples: Counts,
}

#[derive(Clone, Serialize)]
struct Level {
    db: f32,
}

fn state(wake: &Wake) -> Result<TrainingState, PortError> {
    let store = wake.personal.store();
    let taken = store.counts(&[Source::Training, Source::Import])?;
    Ok(TrainingState {
        positive: taken.pos,
        negative: taken.neg,
        room_seconds: taken.room * CLIP / 16_000,
        examples: store.counts(&[Source::Use, Source::Training, Source::Import])?,
    })
}

#[tauri::command(async)]
pub fn wake_training_state(wake: State<Wake>) -> Result<TrainingState, ErrorDto> {
    Ok(state(&wake)?)
}

/// Records one take from the default microphone; it waits for `save_wake_take` or `cancel_wake_take`.
#[tauri::command]
pub async fn record_wake_take(
    app: AppHandle,
    label: Label,
    max_seconds: Option<f32>,
) -> Result<TakeResult, ErrorDto> {
    let seconds = max_seconds.unwrap_or(WORD_SECONDS);
    tauri::async_runtime::spawn_blocking(move || {
        let level = |db| {
            let _ = app.emit(TAKE_LEVEL, Level { db });
        };
        app.state::<Wake>()
            .takes
            .record(&WasapiCapture, label, seconds, &level)
    })
    .await
    .map_err(|e| PortError::Failed(e.to_string()))?
    .map_err(Into::into)
}

/// Keeps the waiting take; every 20 new clips the verifier trains again.
#[tauri::command(async)]
pub fn save_wake_take(wake: State<Wake>) -> Result<TrainingState, ErrorDto> {
    if let Some((label, pcm)) = wake.takes.take_pending() {
        wake.personal.add(label, Source::Training, &pcm)?;
    }
    Ok(state(&wake)?)
}

/// Skip or redo: stops a take being recorded and drops the waiting one.
#[tauri::command(async)]
pub fn cancel_wake_take(wake: State<Wake>) {
    wake.takes.cancel();
}

/// Trains now (the end of the training flow); `false` while there are too few clips.
#[tauri::command]
pub async fn train_wake_verifier(app: AppHandle) -> Result<bool, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Wake>().personal.retrain())
        .await
        .map_err(|e| PortError::Failed(e.to_string()))?
        .map_err(Into::into)
}

/// "Forget my voice": every clip and the verifier.
#[tauri::command(async)]
pub fn forget_wake_voice(wake: State<Wake>) -> Result<(), ErrorDto> {
    Ok(wake.personal.forget()?)
}

/// Imports the recorder script's folder (`pos/`, `neg/`, `room/` of 16 kHz mono WAV), then trains. `None` if the
/// person closed the folder picker.
#[tauri::command]
pub async fn import_wake_recordings(app: AppHandle) -> Result<Option<Counts>, ErrorDto> {
    let (picked, chosen) = oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = picked.send(folder);
    });
    let Some(folder) = chosen.await.ok().flatten() else {
        return Ok(None);
    };
    let folder = folder
        .into_path()
        .map_err(|e| PortError::Failed(e.to_string()))?;
    tauri::async_runtime::spawn_blocking(move || {
        let personal = app.state::<Wake>().personal.clone();
        let mut counts = Counts::default();
        for (label, sub, n) in [
            (Label::Pos, "pos", &mut counts.pos),
            (Label::Neg, "neg", &mut counts.neg),
            (Label::Room, "room", &mut counts.room),
        ] {
            for pcm in wavs(&folder.join(sub)) {
                personal.keep(label, Source::Import, &pcm)?;
                *n += 1;
            }
        }
        personal.retrain()?;
        Ok::<_, PortError>(Some(counts))
    })
    .await
    .map_err(|e| PortError::Failed(e.to_string()))?
    .map_err(Into::into)
}

/// The 16 kHz mono 16-bit WAVs in `dir`; others are skipped with a warning.
fn wavs(dir: &Path) -> Vec<Vec<i16>> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut paths: Vec<_> = entries
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("wav")))
        .collect();
    paths.sort();
    paths
        .into_iter()
        .filter_map(|path| {
            let reader = hound::WavReader::open(&path).ok()?;
            let spec = reader.spec();
            if spec.sample_rate != 16_000 || spec.channels != 1 || spec.bits_per_sample != 16 {
                log::warn!("wake import: skipped a WAV that isn't 16 kHz mono 16-bit");
                return None;
            }
            reader
                .into_samples::<i16>()
                .collect::<Result<Vec<_>, _>>()
                .ok()
        })
        .collect()
}
