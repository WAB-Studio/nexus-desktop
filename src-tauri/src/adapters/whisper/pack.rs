//! The GPU pack (RF-58): whisper.cpp's `whisper-server` built with Vulkan (AMD, NVIDIA, Intel), downloaded only on
//! request from this Nexus version's GitHub release, never in the installer. The zip is kept only if its SHA-256 matches the pinned one, and
//! only the files the server needs are taken out of it, so nothing unverified is ever run.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use sha2::{Digest, Sha256};

use crate::ports::PortError;

/// Built by `.github/workflows/whisper-vulkan.yml` and attached to this version's release, which embeds its
/// SHA-256 and size at build time. A build without them (development, CI) offers no pack.
const SHA256: Option<&str> = option_env!("NEXUS_WHISPER_VULKAN_SHA256");
const SIZE: Option<&str> = option_env!("NEXUS_WHISPER_VULKAN_SIZE");
const STALL: Duration = Duration::from_secs(30);

/// One static exe: Vulkan itself (`vulkan-1.dll`) comes with the GPU driver.
pub const SERVER: &str = "whisper-server.exe";
const FILES: &[&str] = &[SERVER];

fn pinned() -> Option<(&'static str, u64)> {
    Some((SHA256?, SIZE?.parse().ok()?))
}

/// This build carries a pack to offer.
pub fn available() -> bool {
    pinned().is_some()
}

/// Its download size in MB (MiB, as Windows shows file sizes).
pub fn size_mb() -> u64 {
    pinned().map_or(0, |(_, size)| size.div_ceil(1024 * 1024))
}

/// Every file is there: the folder only gets its name once fully extracted, so this is a whole pack.
pub fn installed(dir: &Path) -> bool {
    FILES.iter().all(|file| dir.join(file).is_file())
}

pub fn remove(dir: &Path) -> Result<(), PortError> {
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(failed(e)),
        _ => Ok(()),
    }
}

/// Downloads the pack into `dir`, telling `progress` each new percent; `cancel` stops it and leaves nothing.
pub async fn download(
    dir: &Path,
    progress: impl Fn(u8),
    cancel: &AtomicBool,
) -> Result<(), PortError> {
    let (sha256, size) =
        pinned().ok_or_else(|| PortError::Failed("this build has no GPU pack".into()))?;
    let zip = dir.with_extension("zip.part");
    let result = tokio::select! {
        result = fetch(&zip, size, progress) => result,
        () = super::model::cancelled(cancel) => Err(PortError::Failed("cancelled".into())),
    };
    let result = result.and_then(|()| install(&zip, sha256, dir));
    if let Err(e) = fs::remove_file(&zip) {
        log::warn!("GPU pack: its downloaded zip not deleted: {:?}", e.kind());
    }
    result
}

async fn fetch(zip: &Path, size: u64, progress: impl Fn(u8)) -> Result<(), PortError> {
    if let Some(parent) = zip.parent() {
        fs::create_dir_all(parent).map_err(failed)?;
    }
    let http = reqwest::Client::builder()
        .connect_timeout(STALL)
        .read_timeout(STALL)
        .build()
        .map_err(unavailable)?;
    let mut response = http
        .get(format!(
            "https://github.com/WAB-Studio/nexus-desktop/releases/download/v{}/whisper-vulkan-x64.zip",
            env!("CARGO_PKG_VERSION")
        ))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(unavailable)?;
    let mut file = BufWriter::new(File::create(zip).map_err(failed)?);
    let (mut done, mut shown) = (0u64, None);
    while let Some(chunk) = response.chunk().await.map_err(unavailable)? {
        file.write_all(&chunk).map_err(failed)?;
        done += chunk.len() as u64;
        let percent = (done * 100 / size).min(100) as u8;
        if shown != Some(percent) {
            shown = Some(percent);
            progress(percent);
        }
    }
    file.flush().map_err(failed)
}

/// Extracts the pack's files from `zip` into `dir`, only if the zip's SHA-256 is `sha256`. They go to a temporary
/// folder renamed to `dir` at the end, so a cut extraction never looks installed.
pub fn install(zip: &Path, sha256: &str, dir: &Path) -> Result<(), PortError> {
    let mut hasher = Sha256::new();
    let (mut file, mut buffer) = (File::open(zip).map_err(failed)?, vec![0; 1 << 20]);
    loop {
        match file.read(&mut buffer).map_err(failed)? {
            0 => break,
            read => hasher.update(&buffer[..read]),
        }
    }
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if digest != sha256 {
        return Err(PortError::Failed(
            "the GPU pack failed its integrity check".into(),
        ));
    }
    let mut archive =
        zip::ZipArchive::new(BufReader::new(File::open(zip).map_err(failed)?)).map_err(bad_zip)?;
    let part = dir.with_extension("part");
    remove(&part)?;
    fs::create_dir_all(&part).map_err(failed)?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(bad_zip)?;
        // Only the expected names, by their last part: nothing else from the zip reaches the disk.
        let Some(name) = entry
            .name()
            .map_err(bad_zip)?
            .rsplit(['/', '\\'])
            .next()
            .and_then(|name| FILES.iter().find(|file| **file == name))
        else {
            continue;
        };
        let mut out = BufWriter::new(File::create(part.join(name)).map_err(failed)?);
        io::copy(&mut entry, &mut out).map_err(failed)?;
        out.flush().map_err(failed)?;
    }
    if !installed(&part) {
        remove(&part)?;
        return Err(PortError::Failed("the GPU pack is missing files".into()));
    }
    remove(dir)?;
    fs::rename(&part, dir).map_err(failed)
}

/// Deletes the zip and the half-extracted folder a download cut by closing the app left behind.
pub fn discard_parts(dir: &Path) {
    // Usually neither exists: only a download cut by closing the app leaves them.
    let _ = fs::remove_file(dir.with_extension("zip.part"));
    let _ = remove(&dir.with_extension("part"));
}

/// The pack's folder under the app data folder.
pub fn dir(app_data: &Path) -> PathBuf {
    app_data.join("whisper-gpu")
}

fn unavailable(e: reqwest::Error) -> PortError {
    PortError::Unavailable(e.to_string())
}

fn bad_zip(e: zip::result::ZipError) -> PortError {
    PortError::Failed(format!("the GPU pack's zip: {e}"))
}

fn failed(e: io::Error) -> PortError {
    PortError::Failed(e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// RF-58: a zip whose SHA-256 isn't the pinned one is rejected and nothing of it is extracted.
    #[test]
    fn a_pack_with_another_sha_is_rejected() {
        let root = std::env::temp_dir().join(format!("nexus-pack-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let zip_path = root.join("pack.zip");
        let mut writer = zip::ZipWriter::new(File::create(&zip_path).unwrap());
        for file in FILES {
            writer
                .start_file(
                    format!("Release/{file}"),
                    zip::write::SimpleFileOptions::default(),
                )
                .unwrap();
            writer.write_all(b"not the real build").unwrap();
        }
        writer.finish().unwrap();
        let dir = root.join("whisper-gpu");

        let result = install(&zip_path, &"0".repeat(64), &dir);

        assert!(result.is_err());
        assert!(!installed(&dir));
        assert!(!dir.exists() && !dir.with_extension("part").exists());
        fs::remove_dir_all(root).unwrap();
    }
}
