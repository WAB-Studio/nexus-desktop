//! An engine's program, downloaded as a zip: its folder is there whole or not at all, and only once the zip was the
//! pinned one, so nothing unverified is ever run.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::sync::atomic::AtomicBool;

use sha2::{Digest, Sha256};

use crate::adapters::download::{self, Remote};
use crate::ports::PortError;

/// Downloads the zip and takes out of it, into `dir`, the files `wanted` by their name; `server` must be one. `progress`
/// gets each new percent; `cancel` stops it and leaves nothing.
pub async fn download(
    file: &Remote<'_>,
    dir: &Path,
    server: &str,
    wanted: impl Fn(&str) -> bool,
    progress: impl Fn(u8),
    cancel: &AtomicBool,
) -> Result<(), PortError> {
    let zip = dir.with_extension("zip");
    download::download(file, &zip, progress, cancel).await?;
    let result = install(&zip, file.sha256, dir, server, wanted);
    if let Err(e) = fs::remove_file(&zip) {
        log::warn!("a pack's downloaded zip not deleted: {:?}", e.kind());
    }
    result
}

/// Extracts the files from `zip` into `dir`, only if the zip's SHA-256 is `sha256`. They go to a temporary folder renamed
/// to `dir` at the end, so a cut extraction never looks installed.
pub fn install(
    zip: &Path,
    sha256: &str,
    dir: &Path,
    server: &str,
    wanted: impl Fn(&str) -> bool,
) -> Result<(), PortError> {
    let mut hasher = Sha256::new();
    let (mut file, mut buffer) = (File::open(zip).map_err(failed)?, vec![0; 1 << 20]);
    loop {
        match file.read(&mut buffer).map_err(failed)? {
            0 => break,
            read => hasher.update(&buffer[..read]),
        }
    }
    if download::hex(&hasher.finalize()) != sha256 {
        return Err(PortError::Failed(
            "the pack failed its integrity check".into(),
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
        let name = entry.name().map_err(bad_zip)?;
        let name = name.rsplit(['/', '\\']).next().unwrap_or_default();
        if !wanted(name) {
            continue;
        }
        let mut out = BufWriter::new(File::create(part.join(name)).map_err(failed)?);
        io::copy(&mut entry, &mut out).map_err(failed)?;
        out.flush().map_err(failed)?;
    }
    if !part.join(server).is_file() {
        remove(&part)?;
        return Err(PortError::Failed("the pack is missing files".into()));
    }
    remove(dir)?;
    fs::rename(&part, dir).map_err(failed)
}

pub fn remove(dir: &Path) -> Result<(), PortError> {
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(failed(e)),
        _ => Ok(()),
    }
}

/// Deletes the zip and the half-extracted folder a download cut by closing the app left behind.
pub fn discard_parts(dir: &Path) {
    // Usually none exists: only a download cut by closing the app leaves them.
    let part = dir.with_extension("part");
    for file in [dir.with_extension("zip"), part.clone()] {
        let _ = fs::remove_file(file);
    }
    let _ = remove(&part);
}

fn bad_zip(e: zip::result::ZipError) -> PortError {
    PortError::Failed(format!("the pack's zip: {e}"))
}

fn failed(e: io::Error) -> PortError {
    PortError::Failed(e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// RF-58, RF-35: a zip whose SHA-256 isn't the pinned one is rejected and nothing of it is extracted.
    #[test]
    fn a_pack_with_another_sha_is_rejected() {
        let root = std::env::temp_dir().join(format!("nexus-pack-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let zip_path = root.join("pack.zip");
        let mut writer = zip::ZipWriter::new(File::create(&zip_path).unwrap());
        writer
            .start_file(
                "Release/server.exe",
                zip::write::SimpleFileOptions::default(),
            )
            .unwrap();
        writer.write_all(b"not the real build").unwrap();
        writer.finish().unwrap();
        let dir = root.join("gpu");

        let result = install(&zip_path, &"0".repeat(64), &dir, "server.exe", |_| true);

        assert!(result.is_err());
        assert!(!dir.exists() && !dir.with_extension("part").exists());
        fs::remove_dir_all(root).unwrap();
    }
}
