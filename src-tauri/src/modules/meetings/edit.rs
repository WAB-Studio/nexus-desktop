//! What the meeting detail changes in a processed meeting, only on this PC: its title, its #tags
//! (the labels), the names of its voices, and deleting its audio or its transcript. A meeting not
//! processed yet (no `summary.json`) is refused, so nothing here races processing. Its Nodex note
//! keeps what it was sent with.

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

use uuid::Uuid;

use super::recorder::Channel;
use super::summary::{self, Summary};
use super::transcript;

/// Who each voice is: `speaker N` (and `me`) to a name.
pub type Names = BTreeMap<String, String>;

const NAMES: &str = "speakers.json";

/// The id is a parsed `Uuid`, so the folder can't be outside `root`.
fn processed(root: &Path, id: Uuid) -> io::Result<(PathBuf, Summary)> {
    let dir = root.join(id.to_string());
    let summary = summary::read(&dir).ok_or_else(|| io::Error::from(ErrorKind::NotFound))?;
    Ok((dir, summary))
}

fn save(dir: &Path, summary: &Summary) -> io::Result<()> {
    let temporary = dir.join(format!("{}.tmp", summary::FILE));
    fs::write(&temporary, serde_json::to_vec_pretty(summary)?)?;
    fs::rename(temporary, dir.join(summary::FILE))
}

pub fn rename(root: &Path, id: Uuid, title: &str) -> io::Result<()> {
    let (dir, mut summary) = processed(root, id)?;
    summary.title = title.trim().to_string();
    save(&dir, &summary)
}

/// Nested paths without `#` (`project/subproject`), as Claude writes them.
pub fn set_tags(root: &Path, id: Uuid, tags: &[String]) -> io::Result<()> {
    let (dir, mut summary) = processed(root, id)?;
    summary.tags = tags
        .iter()
        .map(|t| {
            t.trim()
                .trim_start_matches('#')
                .trim_matches('/')
                .to_string()
        })
        .filter(|t| !t.is_empty())
        .collect();
    summary.tags.sort();
    summary.tags.dedup();
    save(&dir, &summary)
}

pub fn names(root: &Path, id: Uuid) -> Names {
    fs::read(root.join(id.to_string()).join(NAMES))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Empty names are dropped.
pub fn set_names(root: &Path, id: Uuid, names: &Names) -> io::Result<()> {
    let (dir, _) = processed(root, id)?;
    let names: Names = names
        .iter()
        .filter(|(_, name)| !name.trim().is_empty())
        .map(|(voice, name)| (voice.clone(), name.trim().to_string()))
        .collect();
    fs::write(dir.join(NAMES), serde_json::to_vec_pretty(&names)?)
}

/// The recording's chunks; the transcript and summary stay.
pub fn delete_audio(root: &Path, id: Uuid) -> io::Result<()> {
    let (dir, _) = processed(root, id)?;
    for entry in fs::read_dir(&dir)? {
        let path = entry?.path();
        if path.extension().is_some_and(|e| e == "wav") {
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

/// `transcript.md` and Deepgram's results; the summary stays.
pub fn delete_transcript(root: &Path, id: Uuid) -> io::Result<()> {
    let (dir, _) = processed(root, id)?;
    let files = [
        dir.join(transcript::FILE),
        transcript::cache(&dir, Channel::App),
        transcript::cache(&dir, Channel::Mic),
    ];
    for file in files {
        match fs::remove_file(file) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// Both channels mixed into one WAV for the detail's player; `None` without audio.
pub fn audio(root: &Path, id: Uuid) -> io::Result<Option<Vec<u8>>> {
    let dir = root.join(id.to_string());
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
