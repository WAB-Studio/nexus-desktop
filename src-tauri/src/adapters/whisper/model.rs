//! Whisper models: downloaded on first use from whisper.cpp's official repository into the app
//! data folder, and kept only if their size and SHA-256 match the published ones.

use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::ports::PortError;

const SOURCE: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
/// A stalled connection fails the download instead of leaving dictation "downloading" until a restart.
const STALL: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WhisperModel {
    Small,
    Medium,
    LargeV3Turbo,
}

/// SPEC: ships with `small` (~470 MB); Settings picks another with `set_whisper_model` (RF-40).
pub const DEFAULT_MODEL: WhisperModel = WhisperModel::Small;
/// What Settings offers, smallest first; the same names `WhisperModel` deserializes from.
pub const MODELS: &[&str] = &["small", "medium", "large-v3-turbo"];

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

    fn file(self) -> &'static str {
        match self {
            Self::Small => "ggml-small.bin",
            Self::Medium => "ggml-medium.bin",
            Self::LargeV3Turbo => "ggml-large-v3-turbo.bin",
        }
    }

    /// Size and SHA-256 published by the source (its Git LFS pointer).
    fn expected(self) -> (u64, &'static str) {
        match self {
            Self::Small => (
                487_601_967,
                "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
            ),
            Self::Medium => (
                1_533_763_059,
                "6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208",
            ),
            Self::LargeV3Turbo => (
                1_624_555_275,
                "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69",
            ),
        }
    }

    /// Its download size in MB (MiB, as Windows shows file sizes).
    pub fn size_mb(self) -> u64 {
        self.expected().0 / (1024 * 1024)
    }

    pub fn path(self, dir: &Path) -> PathBuf {
        dir.join(self.file())
    }
}

/// Downloads `model` into `dir`, telling `progress` each new percent. It is written to a `.part`
/// file that only takes the final name once verified, so a cut or corrupt download is never loaded.
pub async fn download(
    model: WhisperModel,
    dir: &Path,
    progress: impl Fn(u8),
) -> Result<PathBuf, PortError> {
    let (size, sha256) = model.expected();
    let path = model.path(dir);
    let part = path.with_extension("part");
    fs::create_dir_all(dir).map_err(failed)?;
    let http = reqwest::Client::builder()
        .connect_timeout(STALL)
        .read_timeout(STALL)
        .build()
        .map_err(unavailable)?;
    let mut response = http
        .get(format!("{SOURCE}{}", model.file()))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(unavailable)?;
    let mut file = BufWriter::new(File::create(&part).map_err(failed)?);
    let mut hasher = Sha256::new();
    let (mut done, mut shown) = (0u64, None);
    while let Some(chunk) = response.chunk().await.map_err(unavailable)? {
        file.write_all(&chunk).map_err(failed)?;
        hasher.update(&chunk);
        done += chunk.len() as u64;
        let percent = (done * 100 / size).min(100) as u8;
        if shown != Some(percent) {
            shown = Some(percent);
            progress(percent);
        }
    }
    file.flush().map_err(failed)?;
    drop(file);
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if done != size || digest != sha256 {
        let _ = fs::remove_file(&part);
        return Err(PortError::Failed(format!(
            "{} failed its integrity check",
            model.file()
        )));
    }
    fs::rename(&part, &path).map_err(failed)?;
    Ok(path)
}

fn unavailable(e: reqwest::Error) -> PortError {
    PortError::Unavailable(e.to_string())
}

fn failed(e: std::io::Error) -> PortError {
    PortError::Failed(e.to_string())
}
