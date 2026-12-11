//! The person's own "Hey Nexus" examples and the verifier trained on them (RF-55), kept in the encrypted store.

use serde::{Deserialize, Serialize};

use super::PortError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Label {
    /// The wake word.
    Pos,
    /// Something else said: a near miss or a cancelled detection.
    Neg,
    /// The room with nobody speaking.
    Room,
}

impl Label {
    pub fn as_str(self) -> &'static str {
        match self {
            Label::Pos => "pos",
            Label::Neg => "neg",
            Label::Room => "room",
        }
    }
}

/// Where an example came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// A detection the person kept or cancelled.
    Use,
    /// Settings › Voice › Hey Nexus › Train my voice.
    Training,
    /// Recordings imported from a folder.
    Import,
}

impl Source {
    pub fn as_str(self) -> &'static str {
        match self {
            Source::Use => "use",
            Source::Training => "training",
            Source::Import => "import",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Counts {
    pub pos: usize,
    pub neg: usize,
    pub room: usize,
}

pub trait WakeExamples: Send + Sync {
    /// Keeps a clip (16 kHz mono); only the newest `CAP` of each label stay.
    fn add(&self, label: Label, source: Source, pcm: &[i16]) -> Result<(), PortError>;
    fn all(&self) -> Result<Vec<(Label, Vec<i16>)>, PortError>;
    /// Clips per label among `sources`.
    fn counts(&self, sources: &[Source]) -> Result<Counts, PortError>;
    fn verifier(&self) -> Result<Option<Vec<u8>>, PortError>;
    fn save_verifier(&self, weights: &[u8], examples: usize) -> Result<(), PortError>;
    /// "Forget my voice": every clip and the verifier.
    fn forget(&self) -> Result<(), PortError>;
}

/// Newest clips kept per label.
pub const CAP: usize = 300;
