//! Whisper models: downloaded on first use from whisper.cpp's official repository into the app
//! data folder, and kept only if their size and SHA-256 match the published ones.

use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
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

/// SPEC: ships with `small` (~250 MB); Settings picks another with `set_whisper_model` (RF-40).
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
}

/// Downloads `model` into `dir`, telling `progress` each new percent; `cancel` stops it. It is written to a `.part`
/// file that only takes the final name once verified, so a cut or corrupt download is never loaded, and a download
/// that fails or is cancelled deletes it.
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
    let part = model.path(dir).with_extension("part");
    // Cancelled even while the connection waits for its next chunk.
    let result = tokio::select! {
        result = fetch(source, model, dir, progress) => result,
        () = cancelled(cancel) => Err(PortError::Failed("cancelled".into())),
    };
    if result.is_err() {
        // A `.part` left behind is deleted at the next start (`discard_parts`).
        let _ = fs::remove_file(&part);
    }
    result
}

async fn fetch(
    source: &str,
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
        .map_err(reason)?;
    let mut response = http
        .get(format!("{source}{}", model.file()))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(reason)?;
    let mut file = BufWriter::new(File::create(&part).map_err(failed)?);
    let mut hasher = Sha256::new();
    let (mut done, mut shown) = (0u64, None);
    while let Some(chunk) = response.chunk().await.map_err(reason)? {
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
        return Err(PortError::Failed(format!(
            "{} failed its integrity check",
            model.file()
        )));
    }
    fs::rename(&part, &path).map_err(failed)?;
    // The full-precision file earlier versions downloaded, now unused.
    let _ = fs::remove_file(dir.join(model.file().replace("-q8_0", "")));
    Ok(path)
}

/// Waits until `cancel` is set.
pub async fn cancelled(cancel: &AtomicBool) {
    while !cancel.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

/// Deletes the `.part` files a download cut by closing the app left behind.
pub fn discard_parts(dir: &Path) {
    for name in MODELS {
        if let Some(model) = WhisperModel::from_name(name) {
            // Most models were never downloaded, so most of these files don't exist.
            let _ = fs::remove_file(model.path(dir).with_extension("part"));
        }
    }
}

/// What the log needs to tell a dropped connection from a refused or moved file: the error's kind, the HTTP
/// status and the host that answered (never the whole URL, whose query carries a signed token). Only the network
/// kinds are `Unavailable`, the ones the person can fix by checking the connection.
fn reason(e: reqwest::Error) -> PortError {
    let host = e
        .url()
        .and_then(|url| url.host_str())
        .unwrap_or("unknown host")
        .to_owned();
    if let Some(status) = e.status() {
        return PortError::Failed(format!("HTTP {status} from {host}"));
    }
    let kind = if e.is_timeout() {
        "timeout"
    } else if e.is_connect() {
        "connect"
    } else if e.is_body() || e.is_decode() {
        "body"
    } else if e.is_request() {
        "request"
    } else if e.is_redirect() {
        "redirect"
    } else {
        "other"
    };
    let e = e.without_url();
    let mut detail = e.to_string();
    let mut cause = std::error::Error::source(&e);
    while let Some(inner) = cause {
        detail = format!("{detail}: {inner}");
        cause = inner.source();
    }
    let reason = format!("{kind} error with {host}: {detail}");
    match kind {
        "timeout" | "connect" | "body" | "request" => PortError::Unavailable(reason),
        _ => PortError::Failed(reason),
    }
}

fn failed(e: std::io::Error) -> PortError {
    PortError::Failed(e.to_string())
}
