//! Restoring a copy (RF-66). A copy that decrypted and whose manifest this version can read is staged beside the
//! store, its store already under this PC's key; the next start moves it in before anything opens the store or reads
//! the settings. Until then nothing of the person's data changes.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::BackupError;
use super::archive::{FORMAT, RULES, SETTINGS, STORE, Unpacked};
use crate::adapters::backup_store;

/// The store's file in the data folder.
pub const STORE_FILE: &str = "nexus.db";
/// A copy staged whole; `.part` while it is written, so a half-written one is never applied.
const STAGED: &str = "backup-restore";

fn staged(data: &Path) -> PathBuf {
    data.join(STAGED)
}

/// Checks the copy and stages it in `data`. `store_key` is this PC's store key, `migrations` this version's count.
pub fn stage(
    copy: &Unpacked,
    data: &Path,
    store_key: &str,
    migrations: usize,
) -> Result<(), BackupError> {
    let manifest = &copy.manifest;
    if manifest.format != FORMAT {
        return Err(BackupError::Failed(format!(
            "copy format {}",
            manifest.format
        )));
    }
    if manifest.store_migration > migrations {
        return Err(BackupError::Failed(format!(
            "copy from a newer Nexus (migration {})",
            manifest.store_migration
        )));
    }
    let part = data.join(format!("{STAGED}.part"));
    // A leftover of an earlier try, if any; writing the copy below fails on a real problem.
    let _ = fs::remove_dir_all(&part);
    let written = write(copy, &part, store_key).and_then(|()| {
        // Rename below fails if an older staged copy is still there.
        let _ = fs::remove_dir_all(staged(data));
        Ok(fs::rename(&part, staged(data))?)
    });
    if written.is_err()
        && let Err(e) = fs::remove_dir_all(&part)
    {
        log::warn!("backup: a half-written restore not deleted: {:?}", e.kind());
    }
    written
}

/// The copy's store, under this PC's key, its settings and its rules into `part`.
fn write(copy: &Unpacked, part: &Path, store_key: &str) -> Result<(), BackupError> {
    let store = copy
        .files
        .get(STORE)
        .ok_or_else(|| BackupError::Failed("copy without a store".into()))?;
    fs::create_dir_all(part)?;
    fs::write(part.join(STORE), store)?;
    backup_store::rekey(&part.join(STORE), &copy.manifest.store_key, store_key)?;
    for (name, bytes) in &copy.files {
        if name == SETTINGS || name.starts_with(&format!("{RULES}/")) {
            let path = part.join(name);
            fs::create_dir_all(path.parent().expect("inside the staging folder"))?;
            fs::write(path, bytes)?;
        }
    }
    Ok(())
}

/// At start, before the settings and the store open: moves a staged copy in. Each piece is moved whole, so a start
/// cut halfway finishes the rest next time. `true` if a copy was applied.
pub fn apply(data: &Path, config: &Path) -> io::Result<bool> {
    let from = staged(data);
    if !from.is_dir() {
        return Ok(false);
    }
    if from.join(STORE).exists() {
        let store = data.join(STORE_FILE);
        for side in ["-wal", "-shm", "-journal"] {
            if let Err(e) = fs::remove_file(data.join(format!("{STORE_FILE}{side}")))
                && e.kind() != std::io::ErrorKind::NotFound
            {
                log::warn!(
                    "backup: the store's {side} file not deleted before the restore: {:?}",
                    e.kind()
                );
            }
        }
        replace_file(&from.join(STORE), &store)?;
    }
    fs::create_dir_all(config)?;
    if from.join(SETTINGS).exists() {
        replace_file(&from.join(SETTINGS), &config.join(SETTINGS))?;
    }
    if from.join(RULES).is_dir() {
        let rules = config.join(RULES);
        if rules.exists() {
            fs::remove_dir_all(&rules)?;
        }
        fs::rename(from.join(RULES), rules)?;
    }
    fs::remove_dir_all(&from)?;
    Ok(true)
}

/// `apply`, retried for a moment: the Nexus that restarted to restore may still hold the store's file.
pub fn apply_at_start(data: &Path, config: &Path) {
    for _ in 0..10 {
        match apply(data, config) {
            Ok(true) => return log::info!("backup: copy restored"),
            Ok(false) => return,
            Err(e) => log::warn!("backup: restored copy not put in place yet: {e}"),
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
}

fn replace_file(from: &Path, to: &Path) -> io::Result<()> {
    if to.exists() {
        fs::remove_file(to)?;
    }
    fs::rename(from, to)
}
