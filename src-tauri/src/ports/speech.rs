use serde::Serialize;

use super::PortError;

/// A word as it was written down, with the space before it if it has one, and how sure the engine is of it (0 to 1),
/// in the engine's own measure.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Word {
    pub word: String,
    pub probability: f32,
}

/// When someone first speaks and when they end, in seconds from the start.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Speech {
    pub from: f64,
    pub to: f64,
}

/// What someone said, for whoever judges it: every word, right or wrong, and how it was said.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Heard {
    /// Each model is sure of its words in its own measure.
    pub model: &'static str,
    pub words: Vec<Word>,
    /// Silences of half a second or more inside what was said, by its loudness.
    pub pauses: u32,
    /// `None` when nobody speaks.
    pub speech: Option<Speech>,
}

/// What it hears with.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Hearing {
    pub model: &'static str,
    /// On the graphics card.
    pub card: bool,
}

/// Local speech to text that says how each word was heard (RF-35). Blocking: called from a worker thread, never from the
/// UI's.
pub trait Listener: Send + Sync {
    /// `None`: it has no model.
    fn hearing(&self) -> Option<Hearing>;
    /// Someone is about to speak: a heavy engine loads meanwhile.
    fn prepare(&self) -> Result<(), PortError>;
    /// `samples`: mono, 16 kHz, in [-1, 1], 30 s at most, in `language` (BCP-47). `prompt`: a text in the style to write
    /// them down in.
    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
    ) -> Result<Heard, PortError>;
}
