//! One recording of the bar's or Home's dictation (RF-06, RF-56): Deepgram's live stream when it has a key, Whisper
//! on this PC otherwise or when the stream fails. The log says which and why, never the words.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::channel;
use std::thread;
use std::time::Instant;

use tauri::{AppHandle, Manager};

use super::cloud::Cloud;
use super::recorder::{Recorder, Tap};
use super::{Dictation, DictationError, Update, hands_free, send};
use crate::adapters::whisper::WhisperStt;
use crate::adapters::whisper::model::WhisperModel;

/// Dictation is in Spanish or English whatever the UI language (SPEC).
pub(super) const LANGUAGES: &[&str] = &["es", "en"];
/// Less than 0.3 s at 16 kHz is a tap, not speech.
pub const MIN_SAMPLES: usize = 4_800;
/// A dictation is a phrase; this is a key stuck down.
const MOST_SECONDS: usize = 600;

pub(super) struct Session {
    pub id: u64,
    recorder: Recorder,
    cloud: Option<Cloud>,
    pub hands_free: bool,
    pub started: Instant,
    /// The focus was already taken back once.
    pub refocused: bool,
}

/// The local fallback's model and engine.
pub(super) struct Local {
    cpu: Arc<WhisperStt>,
    model: WhisperModel,
    path: PathBuf,
}

impl Local {
    pub fn of(dictation: &Dictation) -> Self {
        let model = dictation.bar_model();
        Self {
            cpu: dictation.cpu.clone(),
            model,
            path: model.path(&dictation.models_dir),
        }
    }
}

impl Session {
    /// Starts recording session `id`. `None` when there is neither Deepgram nor the local model: the field asks to
    /// download it (`Missing`).
    pub fn open(app: &AppHandle, id: u64, hands_free: bool) -> Option<Self> {
        let dictation = app.state::<Dictation>();
        let local = Local::of(&dictation);
        let (signals, watched) = match hands_free {
            true => {
                let (signals, watched) = channel();
                (Some(signals), Some(watched))
            }
            false => (None, None),
        };
        let handle = app.clone();
        let on_text = Box::new(move |text: String| {
            if super::current(&handle, id) {
                send(&handle, Update::Partial { text });
            }
        });
        let (cloud, audio) = match Cloud::open(app, on_text, signals.clone()) {
            Some((cloud, audio)) => (Some(cloud), Some(audio)),
            None => (None, None),
        };
        if cloud.is_none() && !local.path.exists() {
            // On its way already: its progress shows by itself.
            if !dictation.model_download.now() {
                send(
                    app,
                    Update::Missing {
                        size_mb: local.model.size_mb(),
                        model: local.model.name(),
                    },
                );
            }
            return None;
        }
        let mut loud = signals.map(hands_free::loudness);
        let tap: Tap = Box::new(move |read: &[i16]| {
            if let Some(audio) = &audio {
                let _ = audio.send(read.to_vec());
            }
            if let Some(loud) = &mut loud {
                loud(read);
            }
        });
        let Some(recorder) = dictation.microphone.record(MOST_SECONDS, tap) else {
            let error = DictationError::MicrophoneInUse;
            send(app, Update::Failed { error });
            return None;
        };
        if let Some(watched) = watched {
            hands_free::watch(app.clone(), id, watched, cloud.is_some());
        }
        log::info!(
            "dictation: recording ({}) with {}",
            if hands_free { "hands-free" } else { "held" },
            if cloud.is_some() {
                "Deepgram"
            } else {
                local.model.name()
            }
        );
        // Without Deepgram the model loads while the person speaks.
        if cloud.is_none() {
            thread::spawn(move || {
                if let Err(e) = local.cpu.prepare_with(&local.path) {
                    log::warn!("whisper model not loaded: {e}");
                }
            });
        }
        Some(Self {
            id,
            recorder,
            cloud,
            hands_free,
            started: Instant::now(),
            refocused: false,
        })
    }

    /// Esc, × or no speech: the recording and Deepgram's stream end, their words dropped. Never waits for the
    /// microphone.
    pub fn cancel(self) {
        thread::spawn(move || {
            let _ = self.recorder.stop();
        });
    }

    /// The final text: Deepgram's, or the local model's over the whole recording when Deepgram failed.
    pub fn finish(self, local: Local) -> Result<String, DictationError> {
        let samples = self
            .recorder
            .stop()
            .map_err(|e| DictationError::Microphone(e.to_string()))?;
        if samples.len() < MIN_SAMPLES {
            return Ok(String::new());
        }
        let heard = match self.cloud.map(Cloud::finish) {
            Some(Ok(text)) => return Ok(text),
            Some(Err((why, heard))) => {
                log::warn!("dictation: Deepgram failed, local Whisper instead: {why}");
                heard
            }
            None => String::new(),
        };
        if !local.path.exists() {
            log::warn!("dictation: no local model, the words Deepgram heard are kept");
            return match heard.is_empty() {
                true => Err(DictationError::Transcription(
                    "Deepgram failed and Whisper isn't on this PC".into(),
                )),
                false => Ok(heard),
            };
        }
        local
            .cpu
            .transcribe_with(&local.path, &samples, LANGUAGES)
            .map(|(text, _)| text)
            .map_err(|e| DictationError::Transcription(e.to_string()))
    }
}
