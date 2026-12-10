//! What the meeting detail changes, only on this PC: deleting its audio or its transcript (the store
//! keeps Meeting Transcriber's rule that one of the two stays, and its files go too) and the audio the
//! player plays. Title, labels and voices are plain store calls. Its Nodex note keeps what it was sent with.

use std::fs;
use std::io::{self, ErrorKind};
use std::path::Path;

use uuid::Uuid;

use super::artifacts::MT_AUDIO;
use super::manifest;
use super::model::{Artifact, Removable};
use super::recorder::Channel;
use super::service::MeetingError;
use super::transcript;
use crate::ports::meeting_store::MeetingStore;

/// `root` is the meetings folder; artifact paths start from the folder above it (`meetings/<id>/…`).
pub fn delete_audio(store: &dyn MeetingStore, root: &Path, id: Uuid) -> Result<(), MeetingError> {
    refuse(store, root, id, |r| r.audio)?;
    remove(root, &store.remove_audio(id)?)
}

/// The transcript, Deepgram's results and everything summarised from them.
pub fn delete_transcript(
    store: &dyn MeetingStore,
    root: &Path,
    id: Uuid,
) -> Result<(), MeetingError> {
    refuse(store, root, id, |r| r.transcript)?;
    remove(root, &store.remove_transcript(id)?)
}

/// Told apart from a disk failure, so the detail can say why (MT's "the other half is gone").
fn refuse(
    store: &dyn MeetingStore,
    root: &Path,
    id: Uuid,
    half: impl Fn(&Removable) -> bool,
) -> Result<(), MeetingError> {
    if processing(store, root, id)? {
        return Err(MeetingError::NotRemovable(id));
    }
    match store.detail(id)? {
        Some(detail) if half(&detail.removable) => Ok(()),
        _ => Err(MeetingError::NotRemovable(id)),
    }
}

/// A recording of Nexus's own not yet summarised: processing reads its files, and losing them would pay Deepgram
/// again. One moved over from Meeting Transcriber has no manifest and is never processed here.
pub(super) fn processing(
    store: &dyn MeetingStore,
    root: &Path,
    id: Uuid,
) -> Result<bool, MeetingError> {
    let recorded_here = manifest::read(&root.join(id.to_string())).is_ok();
    Ok(recorded_here && store.pending(id)?)
}

fn remove(root: &Path, gone: &[Artifact]) -> Result<(), MeetingError> {
    let base = root.parent().unwrap_or(root);
    for artifact in gone {
        // Paths come from the store as `meetings/<id>/<file>`: never anything outside the meetings folder.
        let path = base.join(&artifact.relative_path);
        if !path.starts_with(root) || artifact.relative_path.contains("..") {
            continue;
        }
        match fs::remove_file(path) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
    }
    Ok(())
}

/// The detail's player: Meeting Transcriber's `audio.wav` when the meeting came from it, else both
/// channels' chunks mixed into one WAV; `None` without audio. The id is a parsed `Uuid`, so the folder
/// can't be outside `root`.
pub fn audio(root: &Path, id: Uuid) -> io::Result<Option<Vec<u8>>> {
    let dir = root.join(id.to_string());
    match fs::read(dir.join(MT_AUDIO)) {
        Ok(bytes) => return Ok(Some(bytes)),
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
        Err(_) => {}
    }
    if !dir.exists() {
        return Ok(None);
    }
    let app = transcript::samples(&dir, Channel::App)?;
    let mic = transcript::samples(&dir, Channel::Mic)?;
    let spec = match (&app, &mic) {
        (Some((spec, _)), _) | (None, Some((spec, _))) => *spec,
        (None, None) => return Ok(None),
    };
    let (app, mic) = (
        app.map(|(_, s)| s).unwrap_or_default(),
        mic.map(|(_, s)| s).unwrap_or_default(),
    );
    let mixed: Vec<i16> = (0..app.len().max(mic.len()))
        .map(|i| {
            let sum = i32::from(app.get(i).copied().unwrap_or(0))
                + i32::from(mic.get(i).copied().unwrap_or(0));
            sum.clamp(i32::from(i16::MIN), i32::from(i16::MAX)) as i16
        })
        .collect();
    transcript::wav(spec, &mixed).map(Some)
}
