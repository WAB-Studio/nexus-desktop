//! `manifest.json`, written beside a recording's chunks when it starts and again when it ends.
//! A manifest without an end is a recording cut short (the PC shut down): recovery finds it.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::detect::MeetingApp;
use super::model::NewMeeting;
use super::tombstone;

const FILE: &str = "manifest.json";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    pub id: Uuid,
    pub app: MeetingApp,
    pub title: String,
    pub process_id: u32,
    pub started_at_ms: u64,
    pub ended_at_ms: Option<u64>,
    /// RF-31: the Discord server as confirmed or corrected when the call ended, empty if cleared;
    /// `None` until answered. The guess itself comes from `title`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server: Option<String>,
    /// Deepgram's language for the final transcription (`es`, `en`…); `None` is `multi`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    /// Pauses that ended, in ms: the meeting's length leaves them out.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub paused_ms: u64,
    /// Each pause and sleep that ended, in order: where the recording's audio left out wall-clock time, so a line can
    /// be placed against other meetings held at the same time (RF-29).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pauses: Vec<Pause>,
    /// Recorded from the test MCP's fake audio (RNF-07): processed only against the fakes, deleted when the run ends.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub test: bool,
}

/// Wall-clock time the recording left out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pause {
    /// When it began.
    pub at_ms: u64,
    pub ms: u64,
}

fn is_zero(ms: &u64) -> bool {
    *ms == 0
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// Through a temporary file, so a cut never leaves half a manifest.
pub fn write(dir: &Path, manifest: &Manifest) -> io::Result<()> {
    write_whole(&dir.join(FILE), &serde_json::to_vec_pretty(manifest)?)
}

/// `bytes` as `path`, all or nothing: written to a temporary file beside it, flushed to the disk, then renamed
/// over it, so a crash leaves either the old file or the new one, never a truncated one.
pub fn write_whole(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".tmp");
    let temporary = path.with_file_name(name);
    let mut file = fs::File::create(&temporary)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(temporary, path)
}

pub fn read(dir: &Path) -> io::Result<Manifest> {
    Ok(serde_json::from_slice(&fs::read(dir.join(FILE))?)?)
}

/// Every recording under `root`, with its folder; a deleted one's folder not yet removed isn't.
pub fn all(root: &Path) -> Vec<(PathBuf, Manifest)> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| {
            let dir = entry.ok()?.path();
            if tombstone::is_marked(&dir) {
                return None;
            }
            match read(&dir) {
                Ok(manifest) => Some((dir, manifest)),
                Err(e) => {
                    // A damaged or half-written recording never stops the start. Only the error's
                    // kind is logged: serde's message can quote the meeting's title.
                    if dir.is_dir() {
                        let name = dir.file_name().unwrap_or_default().to_string_lossy();
                        log::warn!(
                            "meeting folder {name} skipped, its manifest is unreadable: {:?}",
                            e.kind()
                        );
                    }
                    None
                }
            }
        })
        .collect()
}

/// Recordings under `root` that never ended.
pub fn unfinished(root: &Path) -> Vec<(PathBuf, Manifest)> {
    let mut all = all(root);
    all.retain(|(_, m)| m.ended_at_ms.is_none());
    all
}

pub fn add_pause(dir: &Path, at_ms: u64, ms: u64) -> io::Result<()> {
    let mut manifest = read(dir)?;
    manifest.paused_ms += ms;
    manifest.pauses.push(Pause { at_ms, ms });
    write(dir, &manifest)
}

/// Wall-clock ms from the start to the moment `audio_ms` into the recording was heard: the audio leaves pauses and
/// sleeps out, so the ones before it are added back.
pub fn wall_offset(m: &Manifest, audio_ms: u64) -> u64 {
    let mut at = audio_ms;
    for pause in &m.pauses {
        if pause.at_ms.saturating_sub(m.started_at_ms) > at {
            break;
        }
        at += pause.ms;
    }
    at
}

/// How long it recorded: from its start to its end, pauses left out.
pub fn length(m: &Manifest) -> u64 {
    m.ended_at_ms
        .unwrap_or_else(now_ms)
        .saturating_sub(m.started_at_ms)
        .saturating_sub(m.paused_ms)
}

pub fn end(dir: &Path, at_ms: u64) -> io::Result<()> {
    let mut manifest = read(dir)?;
    manifest.ended_at_ms = Some(at_ms);
    write(dir, &manifest)
}

/// Keeps a cut recording: it ended when its last chunk was last written.
pub fn keep(dir: &Path) -> io::Result<()> {
    let last_write = fs::read_dir(dir)?
        .filter_map(|e| e.ok()?.metadata().ok()?.modified().ok())
        .max()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64);
    end(dir, last_write.unwrap_or_else(now_ms))
}

/// The recording's row in the meetings store: `context` is `<app> · <window title>`, so the app can be
/// read back (`app_of`).
pub fn new_meeting(m: &Manifest) -> NewMeeting {
    let app = serde_json::to_value(m.app).expect("apps serialize as strings");
    NewMeeting {
        id: m.id,
        started_at_ms: m.started_at_ms,
        language: m.language.clone().unwrap_or_else(|| "multi".into()),
        context: format!("{} · {}", app.as_str().unwrap_or_default(), m.title),
    }
}

/// The app a `context` names; `Other` for a meeting moved over from Meeting Transcriber.
pub fn app_of(context: &str) -> MeetingApp {
    let name = context.split(" · ").next().unwrap_or_default();
    serde_json::from_value(serde_json::Value::from(name)).unwrap_or(MeetingApp::Other)
}
