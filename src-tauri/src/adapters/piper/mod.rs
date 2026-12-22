//! Piper's voices on this PC (RF-35): ONNX Runtime turns the phoneme ids studyAid's server makes into sound. No
//! espeak-ng and no Piper code, which are GPL.

use std::path::Path;

use serde::Deserialize;

use crate::ports::PortError;

/// What to say, as the server answers it.
#[derive(Debug, Clone, Deserialize)]
pub struct Recipe {
    /// The same for the same sound.
    pub key: String,
    pub turns: Vec<Turn>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Turn {
    pub voice: String,
    /// Each sentence's phoneme ids.
    pub sentences: Vec<Vec<i64>>,
}

/// The recipe's sound as FLAC, with the voices in `voices`. Blocking.
pub fn speak(_voices: &Path, _recipe: &Recipe) -> Result<Vec<u8>, PortError> {
    Err(PortError::Failed("not built yet".into()))
}
