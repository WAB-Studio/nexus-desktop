use std::path::Path;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use super::PortError;

/// One stretch of speech, in milliseconds from the start of the audio that was sent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Utterance {
    pub start_ms: u64,
    pub end_ms: u64,
    /// The voice, numbered from 0, when diarization was asked for.
    pub speaker: Option<u32>,
    pub text: String,
}

/// Speech to text of a whole recording (RF-30's final transcription): Deepgram in the app.
#[async_trait]
pub trait Transcriber: Send + Sync {
    /// `audio`: a 16-bit mono FLAC file, one piece of a channel (`transcript::PIECE_MS`), sent as it is read. `diarize`: tell the voices apart (the meeting app's channel).
    /// `language`: ISO 639-1 (`es`); `None` lets it mix Spanish and English.
    async fn transcribe(
        &self,
        audio: &Path,
        diarize: bool,
        language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError>;
}
