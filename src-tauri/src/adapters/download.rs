//! Large files from the web, one way for all of them: Whisper's and Qwen's models, Piper's voices and the GPU packs. A file is kept
//! only if its size and SHA-256 are the published ones, so nothing unverified is ever loaded or run.

use std::fs::{self, File};
use std::io::{self, BufWriter, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::ports::PortError;

/// A stalled connection fails the download instead of leaving it under way until a restart.
const STALL: Duration = Duration::from_secs(30);

pub struct Remote<'a> {
    pub url: String,
    pub size: u64,
    pub sha256: &'a str,
}

/// How a download the person asked for in Settings goes, for its view.
#[derive(Clone, Serialize)]
#[serde(
    tag = "state",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum Update {
    Downloading { percent: u8 },
    Ready,
    Cancelled,
    Failed { detail: String, disk_full: bool },
}

impl Update {
    pub fn failed(e: &PortError) -> Self {
        Self::Failed {
            detail: e.to_string(),
            disk_full: matches!(e, PortError::Refused { code, .. } if *code == DISK_FULL),
        }
    }
}

/// A file's failure for want of room, as a `PortError::Refused`.
const DISK_FULL: &str = "disk_full";

/// One download at a time of a kind, with its cancel switch. Nothing else waits for it.
#[derive(Default)]
pub struct Running(Mutex<Option<Arc<AtomicBool>>>);

impl Running {
    /// `None` while another one runs. Whoever starts it says when it ends.
    pub fn start(&self) -> Option<Arc<AtomicBool>> {
        let mut running = self.0.lock().unwrap();
        if running.is_some() {
            return None;
        }
        Some(running.insert(Arc::default()).clone())
    }

    pub fn end(&self) {
        self.0.lock().unwrap().take();
    }

    pub fn now(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }

    pub fn cancel(&self) {
        if let Some(cancel) = &*self.0.lock().unwrap() {
            cancel.store(true, Ordering::SeqCst);
        }
    }
}

/// Downloads `file` to `path`, telling `progress` each new percent; `cancel` stops it. It is written to a `.part` file
/// that only takes the final name once verified, and a download that fails or is cancelled deletes it.
pub async fn download(
    file: &Remote<'_>,
    path: &Path,
    progress: impl Fn(u8),
    cancel: &AtomicBool,
) -> Result<(), PortError> {
    // Cancelled even while the connection waits for its next chunk.
    let result = tokio::select! {
        result = fetch(file, path, progress) => result,
        () = cancelled(cancel) => Err(PortError::Failed("cancelled".into())),
    };
    if result.is_err() {
        // One left behind is deleted at the next start (`discard_parts`).
        let _ = fs::remove_file(path.with_extension("part"));
    }
    result
}

async fn fetch(remote: &Remote<'_>, path: &Path, progress: impl Fn(u8)) -> Result<(), PortError> {
    let part = path.with_extension("part");
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(failed)?;
    }
    let http = reqwest::Client::builder()
        .connect_timeout(STALL)
        .read_timeout(STALL)
        .build()
        .map_err(reason)?;
    let mut response = http
        .get(&remote.url)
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
        let percent = (done * 100 / remote.size.max(1)).min(100) as u8;
        if shown != Some(percent) {
            shown = Some(percent);
            progress(percent);
        }
    }
    file.flush().map_err(failed)?;
    drop(file);
    if done != remote.size || hex(&hasher.finalize()) != remote.sha256 {
        return Err(PortError::Failed(format!(
            "{} failed its integrity check",
            path.file_name().unwrap_or_default().to_string_lossy()
        )));
    }
    fs::rename(&part, path).map_err(failed)
}

pub fn hex(digest: &[u8]) -> String {
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Waits until `cancel` is set.
async fn cancelled(cancel: &AtomicBool) {
    while !cancel.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

/// Deletes the `.part` files in `dir` that a download cut by closing the app left behind.
pub fn discard_parts(dir: &Path) {
    // No folder until something is downloaded.
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path
            .extension()
            .is_some_and(|extension| extension == "part")
            && path.is_file()
        {
            let _ = fs::remove_file(path);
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

pub(super) fn failed(e: io::Error) -> PortError {
    let detail = e.to_string();
    match no_space(&e) {
        true => PortError::Refused {
            code: DISK_FULL,
            detail,
        },
        false => PortError::Failed(detail),
    }
}

/// Windows' `ERROR_HANDLE_DISK_FULL` (39) and `ERROR_DISK_FULL` (112) are reported as other kinds by some calls.
pub fn no_space(e: &io::Error) -> bool {
    e.kind() == io::ErrorKind::StorageFull || matches!(e.raw_os_error(), Some(39 | 112))
}
