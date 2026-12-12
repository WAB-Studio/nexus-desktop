//! A deleted meeting stays deleted (RF-42): its folder is marked before its rows go, so a folder that can't be
//! removed then (a file open) is skipped by `manifest::all` and removed on the next start, instead of being
//! imported or processed again.

use std::fs;
use std::io::{self, ErrorKind};
use std::path::Path;

use uuid::Uuid;

use crate::ports::meeting_store::MeetingStore;

const MARK: &str = "deleted";

/// A folder that doesn't exist needs no mark.
pub fn mark(dir: &Path) -> io::Result<()> {
    match fs::write(dir.join(MARK), []) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

pub fn unmark(dir: &Path) {
    if let Err(e) = fs::remove_file(dir.join(MARK))
        && e.kind() != std::io::ErrorKind::NotFound
    {
        log::warn!("a meeting's deleted mark not removed: {:?}", e.kind());
    }
}

pub fn is_marked(dir: &Path) -> bool {
    dir.join(MARK).exists()
}

/// Removes a marked folder with its mark last, so a removal cut short by an open file leaves it marked.
pub fn remove(dir: &Path) -> io::Result<()> {
    let entries = match fs::read_dir(dir) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        entries => entries?,
    };
    for entry in entries {
        let path = entry?.path();
        if path.file_name().is_some_and(|n| n == MARK) {
            continue;
        }
        if path.is_dir() {
            fs::remove_dir_all(&path)?;
        } else {
            fs::remove_file(&path)?;
        }
    }
    fs::remove_dir_all(dir)
}

/// On start, before anything reads the folders: a marked folder whose rows are gone is removed; one whose rows
/// are still there is from a delete that never committed, so it loses its mark.
pub fn sweep(root: &Path, store: &dyn MeetingStore) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for dir in entries.filter_map(|e| Some(e.ok()?.path())) {
        let id = dir
            .file_name()
            .and_then(|n| Uuid::parse_str(n.to_str()?).ok());
        let Some(id) = id.filter(|_| is_marked(&dir)) else {
            continue;
        };
        match store.exists(id) {
            Ok(false) => {
                if let Err(e) = remove(&dir) {
                    log::warn!(
                        "deleted meeting {id}: folder not removed yet: {:?}",
                        e.kind()
                    );
                }
            }
            Ok(true) => unmark(&dir),
            Err(e) => {
                log::warn!("deleted meetings' folders not checked: {e}");
                return;
            }
        }
    }
}
