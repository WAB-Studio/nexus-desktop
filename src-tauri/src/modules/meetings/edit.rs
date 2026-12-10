//! What the meeting detail changes, only on this PC: deleting its audio or its transcript (the store
//! keeps Meeting Transcriber's rule that one of the two stays, and its files go too) and the audio the
//! player plays. Title, labels and voices are plain store calls. Its Nodex note keeps what it was sent with.

use std::fs;
use std::io::{self, Cursor, ErrorKind};
use std::path::Path;

use hound::WavWriter;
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
    // Read a chunk at a time: only the mixed WAV is held, not each channel and the mix as well.
    let (app_spec, app) = transcript::stream(&dir, Channel::App)?;
    let (mic_spec, mic) = transcript::stream(&dir, Channel::Mic)?;
    let Some(spec) = app_spec.or(mic_spec) else {
        return Ok(None);
    };
    let mut out = Cursor::new(Vec::new());
    let mut writer = WavWriter::new(&mut out, spec).map_err(io::Error::other)?;
    let (mut app, mut mic) = (app.fuse(), mic.fuse());
    loop {
        let (a, m) = (app.next(), mic.next());
        if a.is_none() && m.is_none() {
            break;
        }
        let sum = i32::from(a.unwrap_or(0)) + i32::from(m.unwrap_or(0));
        let mixed = sum.clamp(i32::from(i16::MIN), i32::from(i16::MAX)) as i16;
        writer.write_sample(mixed).map_err(io::Error::other)?;
    }
    writer.finalize().map_err(io::Error::other)?;
    Ok(Some(out.into_inner()))
}
