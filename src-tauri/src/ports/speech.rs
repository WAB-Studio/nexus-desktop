use super::PortError;

/// Local speech to text (RF-06). Blocking: called from a worker thread, never from the UI's.
pub trait SpeechToText: Send + Sync {
    /// Recording has started: a heavy engine loads meanwhile, so the release isn't kept waiting.
    fn prepare(&self) -> Result<(), PortError>;
    /// `samples`: mono, 16 kHz, in [-1, 1]. The phrase is in one of `languages` (ISO 639-1,
    /// `es`, `en`), which the engine tells apart.
    fn transcribe(&self, samples: &[f32], languages: &[&str]) -> Result<String, PortError>;
}
