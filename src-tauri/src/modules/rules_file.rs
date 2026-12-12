//! A module's editable rules file (RF-41): shipped in `rules/<module>/`, copied on first run to the app's config
//! folder, and read from there so the person's edits survive updates. A copy the person never edited follows the
//! shipped default when an update changes it: next to the copy, `<file>.default` keeps the hash of the default it
//! was copied from.

use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use sha2::{Digest, Sha256};

/// Every default shipped before `<file>.default` existed (0.1.0 to 0.1.3, all the same): a copy with one of these
/// hashes and no `.default` file was never edited.
const SHIPPED: &[&str] = &[
    "7251879cc7195397416467edd6346f39ec951ca9f1f148ea2f9c8e3f2e1f9985", // homefund/rules.md
    "8e52f1c3126be7c3312a03a6b6dc51843c0dfcfd832c7572cb3432fd68182394", // nodex/rules.md
    "7765c71476d49d484c8790c5c90aadb161804eecbdd50105d5e0f0d3fc7e245f", // timelog/rules.md
    "5c7f32e86934402a80030e9ea7af66d91f130705c6da4b76cb19299388c5d987", // timelog/exclude.txt
    "22e59d7773ae1d30bc0449434932b6155d1fcf312bf6dfbedc4b5378565c0322", // wordbook/rules.md
];

/// Tries at reading a copy another process holds (an antivirus, an editor saving), a moment apart.
const READ_TRIES: u32 = 3;
const READ_RETRY: Duration = Duration::from_millis(100);

/// The person's copy at `path`, created from `default` the first time and replaced by a new `default` while it is
/// unedited. Unreadable → the default. Best effort throughout: without the copy the default still applies.
pub fn load(path: &Path, default: &str) -> String {
    read(path, default).unwrap_or_else(|| default.into())
}

/// `load`, but `None` when the copy exists and still can't be read after a few tries.
pub fn read(path: &Path, default: &str) -> Option<String> {
    let new = digest(default);
    // Only a missing copy is created: one that can't be read now (locked) is never overwritten, and one saved in
    // another encoding by an outside editor is read as well as it can be.
    let mut read = fs::read(path);
    for _ in 1..READ_TRIES {
        match &read {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                thread::sleep(READ_RETRY);
                read = fs::read(path);
            }
            _ => break,
        }
    }
    let current = match read {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if let Some(dir) = path.parent() {
                // Writing the default below fails without it, and says so.
                let _ = fs::create_dir_all(dir);
            }
            copy(path, default, &new);
            return Some(default.into());
        }
        Err(e) => {
            log::warn!("{} not read: {e}", path.display());
            return None;
        }
    };
    let hash = digest(&current);
    if hash == new {
        // Also after "Restore default" in the editor: from now on it follows the default again.
        if fs::read_to_string(marker(path)).ok().as_deref() != Some(new.as_str())
            && let Err(e) = fs::write(marker(path), &new)
        {
            log::warn!("rules file: its default marker not written: {:?}", e.kind());
        }
        return Some(current);
    }
    let untouched = match fs::read_to_string(marker(path)) {
        Ok(copied) => copied.trim() == hash,
        Err(_) => SHIPPED.contains(&hash.as_str()),
    };
    if untouched {
        copy(path, default, &new);
        return Some(default.into());
    }
    log::info!(
        "{} was edited, so it is kept; the new default isn't applied",
        path.display()
    );
    Some(current)
}

fn copy(path: &Path, default: &str, hash: &str) {
    let written = fs::write(path, default).and_then(|()| fs::write(marker(path), hash));
    if let Err(e) = written {
        log::warn!("rules file: its default not written: {:?}", e.kind());
    }
}

const MARKER: &str = "default";

/// `<file>.default`, next to the copy.
fn marker(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(format!(".{MARKER}"));
    PathBuf::from(name)
}

/// A `.default` marker, not a rules file.
pub fn is_marker(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension == MARKER)
}

/// SHA-256 in hex, with Windows line ends read as `\n` so a checkout's endings don't count as an edit.
fn digest(text: &str) -> String {
    Sha256::digest(text.replace("\r\n", "\n").as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
