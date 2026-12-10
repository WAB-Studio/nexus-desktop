//! What the meeting detail changes, only on this PC: deleting its audio or its transcript (the store
//! keeps Meeting Transcriber's rule that one of the two stays, and its files go too). Title, labels and
//! voices are plain store calls. Its Nodex note keeps what it was sent with.

use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use hound::WavWriter;
use uuid::Uuid;

use super::model::{Artifact, Removable};
use super::service::MeetingError;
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
        Some(_) => Err(MeetingError::NotRemovable(id)),
        None => Err(MeetingError::Gone(id)),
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
