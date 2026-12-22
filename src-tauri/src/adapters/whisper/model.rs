//! Whisper models: downloaded on first use from whisper.cpp's official repository into the app
//! data folder, and kept only if their size and SHA-256 match the published ones.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use serde::Deserialize;

use crate::adapters::download::{self, Remote};
use crate::ports::PortError;

const SOURCE: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WhisperModel {
    Small,
    Medium,
    LargeV3Turbo,
}

/// SPEC: ships with `small` (~250 MB); Settings picks another with `set_whisper_model` (RF-40).
pub const DEFAULT_MODEL: WhisperModel = WhisperModel::Small;
/// What Settings offers, smallest first.
pub const MODELS: [WhisperModel; 3] = [
    WhisperModel::Small,
    WhisperModel::Medium,
    WhisperModel::LargeV3Turbo,
];

impl WhisperModel {
    pub fn name(self) -> &'static str {
        match self {
            Self::Small => "small",
            Self::Medium => "medium",
            Self::LargeV3Turbo => "large-v3-turbo",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        serde_json::from_value(serde_json::Value::from(name)).ok()
    }

    /// 8-bit quantized: about half the RAM of the full-precision files, with the same transcriptions.
    fn file(self) -> &'static str {
        match self {
            Self::Small => "ggml-small-q8_0.bin",
            Self::Medium => "ggml-medium-q8_0.bin",
            Self::LargeV3Turbo => "ggml-large-v3-turbo-q8_0.bin",
        }
    }

    /// Size and SHA-256 published by the source (its Git LFS pointer).
    fn expected(self) -> (u64, &'static str) {
        match self {
            Self::Small => (
                264_464_607,
                "49c8fb02b65e6049d5fa6c04f81f53b867b5ec9540406812c643f177317f779f",
            ),
            Self::Medium => (
                823_369_779,
                "42a1ffcbe4167d224232443396968db4d02d4e8e87e213d3ee2e03095dea6502",
            ),
            Self::LargeV3Turbo => (
                874_188_075,
                "317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1",
            ),
        }
    }

    /// Settings' models run on the CPU, where the bigger ones take several times as long: an English phrase took
    /// 2.4 s with `small` and 10.6 s with `large-v3-turbo` on a Ryzen 7 9800X3D.
    pub fn slow(self) -> bool {
        self != Self::Small
    }

    /// Its download size in MB (MiB, as Windows shows file sizes).
    pub fn size_mb(self) -> u64 {
        self.expected().0 / (1024 * 1024)
    }

    pub fn path(self, dir: &Path) -> PathBuf {
        dir.join(self.file())
    }

    /// The model `path` holds.
    pub fn at(path: &Path) -> Option<Self> {
        MODELS
            .into_iter()
            .find(|model| path.ends_with(model.file()))
    }
}

/// Downloads `model` into `dir`, telling `progress` each new percent; `cancel` stops it.
pub async fn download(
    model: WhisperModel,
    dir: &Path,
    progress: impl Fn(u8),
    cancel: &AtomicBool,
) -> Result<PathBuf, PortError> {
    download_from(SOURCE, model, dir, progress, cancel).await
}

/// `download` from `source` instead of whisper.cpp's repository: tests point it at a local server.
pub async fn download_from(
    source: &str,
    model: WhisperModel,
    dir: &Path,
    progress: impl Fn(u8),
    cancel: &AtomicBool,
) -> Result<PathBuf, PortError> {
    let (size, sha256) = model.expected();
    let file = Remote {
        url: format!("{source}{}", model.file()),
        size,
        sha256,
    };
    let path = model.path(dir);
    download::download(&file, &path, progress, cancel).await?;
    // The full-precision file earlier versions downloaded, now unused.
    let _ = fs::remove_file(dir.join(model.file().replace("-q8_0", "")));
    Ok(path)
}
