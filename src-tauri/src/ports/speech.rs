use serde::Serialize;

use super::PortError;

/// A word as it was written down, with the space before it if it has one, and how sure the engine is of it (0 to 1),
/// in the engine's own measure.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Word {
    pub word: String,
    pub probability: f32,
}

/// What someone said, for whoever judges it: every word, right or wrong, and how it was said.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Heard {
    /// Each model is sure of its words in its own measure.
    pub model: &'static str,
    pub text: String,
    pub words: Vec<Word>,
    /// Silences of half a second or more inside what was said, by its loudness.
    pub pauses: u32,
    /// From the first sound said to the last, by its loudness.
    pub seconds: f64,
}

/// Local speech to text (RF-06). Blocking: called from a worker thread, never from the UI's.
pub trait SpeechToText: Send + Sync {
    /// Recording has started: a heavy engine loads meanwhile, so the release isn't kept waiting.
    fn prepare(&self) -> Result<(), PortError>;
    /// `samples`: mono, 16 kHz, in [-1, 1]. The phrase is in one of `languages` (ISO 639-1,
    /// `es`, `en`), which the engine tells apart.
    fn transcribe(&self, samples: &[f32], languages: &[&str]) -> Result<String, PortError>;
}

/// An engine that also says how each word was heard.
pub trait Listener: SpeechToText {
    /// A recording as long as it is, in `language` (BCP-47). `prompt`: a text in the style to write it down in.
    /// `progress`: how much of a long one is written down, in percent; a short one says nothing.
    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
        progress: &dyn Fn(u8),
    ) -> Result<Heard, PortError>;
}
