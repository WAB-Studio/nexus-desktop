//! Settings › Meetings › Storage: what the meetings folder holds and freeing space. Nexus keeps the
//! folder in its app data (SPEC › Meetings data), so unlike Meeting Transcriber it can't be moved.

use std::fs;
use std::io;
use std::path::Path;

use serde::Serialize;

use super::edit;
use super::manifest;
use super::service::MeetingError;
use crate::ports::meeting_store::MeetingStore;

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub folder: String,
    pub bytes: u64,
    /// Of it, recordings (WAV).
    pub audio_bytes: u64,
    pub meetings: usize,
}

/// What freeing space removed, or would remove.
#[derive(Debug, Default, Serialize)]
pub struct Freed {
    pub meetings: usize,
    pub bytes: u64,
}

/// Every meeting the list shows is counted, recorded here or not (R7-12); the sizes are the folder's.
pub fn usage(store: &dyn MeetingStore, root: &Path) -> Result<Usage, MeetingError> {
    let mut usage = Usage {
        folder: root.display().to_string(),
        meetings: store.list()?.len(),
        ..Usage::default()
    };
    let Ok(folders) = fs::read_dir(root) else {
        return Ok(usage); // nothing recorded yet
    };
    for folder in folders.flatten().filter(|e| e.path().is_dir()) {
        // A meeting deleted meanwhile is just not counted.
        let (all, audio) = sizes(&folder.path()).unwrap_or_default();
        usage.bytes += all;
        usage.audio_bytes += audio;
    }
    Ok(usage)
}

/// Every file's bytes, and the WAV files' bytes, of one meeting's folder.
fn sizes(dir: &Path) -> io::Result<(u64, u64)> {
    let (mut all, mut audio) = (0, 0);
    for file in fs::read_dir(dir)?.flatten() {
        let Ok(metadata) = file.metadata() else {
            continue; // gone since the folder was read
        };
        let len = metadata.len();
        all += len;
        if file.path().extension().is_some_and(|ext| ext == "wav") {
            audio += len;
        }
    }
    Ok((all, audio))
}

/// Deletes the audio of transcribed meetings started more than `days` ago, keeping their transcript and
/// summary (MT's rule: one half stays). Never one still processing. `dry_run` only counts.
pub fn free_audio(
    store: &dyn MeetingStore,
    root: &Path,
    days: u64,
    dry_run: bool,
) -> Result<Freed, MeetingError> {
    let before = manifest::now_ms().saturating_sub(days * 24 * 60 * 60 * 1000);
    let mut freed = Freed::default();
    for meeting in store.list()? {
        if meeting.audio_removed
            || meeting.started_at_ms >= before
            || !store.is_transcribed(meeting.id)?
            || edit::processing(store, root, meeting.id)?
        {
            continue;
        }
        let (_, audio) = sizes(&root.join(meeting.id.to_string())).unwrap_or_default();
        if audio == 0 {
            continue;
        }
        if !dry_run {
            edit::delete_audio(store, root, meeting.id)?;
        }
        freed.meetings += 1;
        freed.bytes += audio;
    }
    Ok(freed)
}
