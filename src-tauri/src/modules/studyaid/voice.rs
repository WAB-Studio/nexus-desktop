//! Nexus's local voice for studyAid's page (RF-35): the page starts the microphone, then stops it
//! and gets the text, transcribed on this PC by the same engine as the bar's dictation (RF-06).
//! Only studyAid's webview can call it (capabilities/studyaid.json, RNF-08).

use std::sync::{Arc, Mutex};
use std::thread;

use serde::Serialize;
use tauri::{App, Manager};

use crate::dictation::recorder::Recorder;
use crate::ports::audio::AudioCapture;
use crate::ports::speech::SpeechToText;

/// `window.nexus.dictation` in studyAid's page: it detects Nexus by it and uses it instead of the
/// browser's voice. Errors reject with `{ code, detail }`.
pub const BRIDGE: &str = r#"Object.defineProperty(window, "nexus", { value: Object.freeze({
  dictation: Object.freeze({
    start: () => window.__TAURI_INTERNALS__.invoke("studyaid_start_dictation"),
    stop: (language) => window.__TAURI_INTERNALS__.invoke("studyaid_stop_dictation", { language }),
    cancel: () => window.__TAURI_INTERNALS__.invoke("studyaid_stop_dictation", { language: null }),
  }),
}) });"#;

/// Reaches the page as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum VoiceError {
    #[error("not recording")]
    NotRecording,
    #[error("microphone: {0}")]
    Microphone(String),
    #[error("transcription: {0}")]
    Transcription(String),
}

pub struct Voice {
    stt: Arc<dyn SpeechToText>,
    capture: Arc<dyn AudioCapture>,
    recording: Mutex<Option<Recorder>>,
}

/// `stt` is the bar's dictation engine, so the Whisper model chosen in Settings applies here too.
pub fn setup(app: &App, stt: Arc<dyn SpeechToText>, capture: Arc<dyn AudioCapture>) {
    app.manage(Voice {
        stt,
        capture,
        recording: Mutex::new(None),
    });
}

impl Voice {
    /// A second start keeps the recording under way.
    pub fn start(&self) {
        let mut recording = self.recording.lock().unwrap();
        if recording.is_some() {
            return;
        }
        *recording = Some(Recorder::start(self.capture.clone()));
        // The model loads while the student speaks.
        let stt = self.stt.clone();
        thread::spawn(move || {
            if let Err(e) = stt.prepare() {
                log::warn!("whisper model not loaded: {e}");
            }
        });
    }

    /// Blocking. `language` is the page's BCP-47 tag (`es-ES`); Whisper takes its ISO 639-1 part.
    pub fn stop(&self, language: &str) -> Result<String, VoiceError> {
        let recorder = self
            .recording
            .lock()
            .unwrap()
            .take()
            .ok_or(VoiceError::NotRecording)?;
        let samples = recorder
            .stop()
            .map_err(|e| VoiceError::Microphone(e.to_string()))?;
        let language = language
            .split('-')
            .next()
            .unwrap_or_default()
            .to_lowercase();
        self.stt
            .transcribe(&samples, &[&language])
            .map(|text| text.trim().to_string())
            .map_err(|e| VoiceError::Transcription(e.to_string()))
    }

    /// Drops a recording, as when studyAid's view closes.
    pub fn cancel(&self) {
        if let Some(recorder) = self.recording.lock().unwrap().take() {
            // Its audio is not wanted: studyAid's view closed.
            let _ = recorder.stop();
        }
    }
}
