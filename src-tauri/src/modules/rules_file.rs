//! A module's editable rules file (RF-41): shipped in `rules/<module>/`, copied on first run to the app's config
//! folder, and read from there so the person's edits survive updates.

use std::path::Path;

/// The person's copy at `path`, created from `default` the first time. Unreadable → the default.
pub fn load(path: &Path, default: &str) -> String {
    if !path.exists() {
        // Best effort: without the copy the default still applies.
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(path, default);
    }
    std::fs::read_to_string(path).unwrap_or_else(|_| default.into())
}
