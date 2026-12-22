//! studyAid's voice, all of it on this PC (RF-35). Listening: the page starts the microphone, then stops it and gets the
//! text, heard by the same engine as the bar's dictation (RF-06), or a recording kept with its words. Speaking: what
//! the server says to say, as a sound the page plays through the media scheme.

use std::sync::{Arc, Mutex};
use std::thread;

use serde::Serialize;
use serde_json::Value;
use tauri::{App, AppHandle, Manager};

use crate::adapters::studyaid::{ApiRequest, StudyAidError};
use crate::dictation::recorder::Recorder;
use crate::ports::audio::AudioCapture;
use crate::ports::speech::SpeechToText;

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
    #[serde(untagged)]
    #[error(transparent)]
    Server(#[from] StudyAidError),
}

/// A recording the server keeps (`KeptRecording`, `app/shared/recordings.ts`).
#[derive(Debug, Clone, Serialize)]
pub struct Take {
    pub recording: String,
    /// As the server keeps it; `null` when it could not be heard.
    pub heard: Value,
    /// Plays it back, through the media scheme.
    pub path: String,
}

/// A sound ready to play.
#[derive(Debug, Clone, Serialize)]
pub struct Said {
    /// For the media scheme.
    pub path: String,
    /// How long it is, which is what shadowing compares with.
    pub seconds: f64,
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

    /// Drops a recording, as when Nexus's window closes.
    pub fn cancel(&self) {
        if let Some(recorder) = self.recording.lock().unwrap().take() {
            // Its audio is not wanted.
            let _ = recorder.stop();
        }
    }
}

/// Stops the recording and keeps it on the server with the words heard in it. Blocking work goes off this task.
pub async fn keep(_app: &AppHandle, _language: String) -> Result<Take, VoiceError> {
    Err(StudyAidError::NotBuilt.into())
}

/// The sound of what `request` answers to say (a word, a card, a turn of a conversation).
pub async fn say(_app: &AppHandle, _request: ApiRequest) -> Result<Said, VoiceError> {
    Err(StudyAidError::NotBuilt.into())
}
