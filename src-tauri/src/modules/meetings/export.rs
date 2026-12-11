//! Settings › Meetings › Storage › Export, as Meeting Transcriber's: one folder per meeting with what was
//! ticked (audio, transcript, summary) and the corrections at the root, written under a `.partial` name
//! and renamed once whole, so a half export never looks finished. Texts go out as they are read, corrected.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Local};
use serde::{Deserialize, Serialize};

use super::corrections::{self, Correction};
use super::model::{Detail, voice_name, with_voice_names};
use super::player;
use super::service::MeetingError;
use crate::i18n::{language, text};
use crate::ports::meeting_store::MeetingStore;

/// What Windows refuses in a folder name.
const FORBIDDEN: [char; 9] = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
/// How much audio is read and written at a time.
const PIECE: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Kinds {
    pub audio: bool,
    pub transcripts: bool,
    pub summaries: bool,
    pub corrections: bool,
}

#[derive(Serialize)]
struct About<'a> {
    id: String,
    title: Option<&'a str>,
    context: &'a str,
    started_at: String,
    duration_ms: Option<u64>,
    language: &'a str,
    labels: &'a [String],
}

/// Writes the export into a new folder inside `into`; returns it and how many meetings it holds.
pub fn write(
    store: &dyn MeetingStore,
    all: &[Correction],
    root: &Path,
    into: &Path,
    kinds: Kinds,
) -> Result<(PathBuf, usize), MeetingError> {
    let export = format!("nexus-meetings-{}", Local::now().format("%Y%m%d-%H%M%S"));
    let done = into.join(&export);
    let partial = into.join(format!("{export}.partial"));
    fs::create_dir_all(&partial)?;
    // A failed export (a full disk, a removed drive) takes its half folder away: it can hold gigabytes of audio.
    let count = fill(store, all, root, &partial, kinds).inspect_err(|_| {
        if let Err(e) = fs::remove_dir_all(&partial) {
            log::warn!(
                "a failed meeting export's folder not removed: {:?}",
                e.kind()
            );
        }
    })?;
    fs::rename(&partial, &done)?;
    Ok((done, count))
}

fn fill(
    store: &dyn MeetingStore,
    all: &[Correction],
    root: &Path,
    partial: &Path,
    kinds: Kinds,
) -> Result<usize, MeetingError> {
    let export = partial.file_stem().unwrap_or_default().to_string_lossy();
    let mut used = HashSet::new();
    let mut index = format!("# {export}\n\n");
    let listed = store.list()?;
    for meeting in &listed {
        let Some(mut detail) = store.detail(meeting.id)? else {
            continue;
        };
        corrections::correct_detail(&mut detail, all);
        let folder = unused(&mut used, folder_name(&detail));
        let dir = partial.join(&folder);
        fs::create_dir_all(&dir)?;
        index += &format!("- [{folder}](<{folder}/>)\n");
        let l = &detail.listed;
        let about = About {
            id: l.id.to_string(),
            title: l.title.as_deref(),
            context: &l.context,
            started_at: local(l.started_at_ms).to_rfc3339(),
            duration_ms: l.duration_ms,
            language: &l.language,
            labels: &l.labels,
        };
        fs::write(dir.join("meeting.json"), json(&about))?;
        if kinds.audio
            && let Some(audio) = player::open(root, l.id)?
        {
            // A piece at a time, as the player reads it: a long meeting never sits in memory whole.
            let mut file = File::create(dir.join("audio.wav"))?;
            let mut at = 0;
            while at < audio.size() {
                let end = audio.size().min(at + PIECE);
                file.write_all(&audio.read(at, end)?)?;
                at = end;
            }
        }
        if kinds.transcripts {
            let chosen = corrections::for_meeting(all, l.id, &l.labels);
            let mut turns = store.turns(l.id)?;
            corrections::correct_turns(&mut turns, &chosen);
            if !turns.is_empty() {
                let lines: String = turns
                    .iter()
                    .map(|t| {
                        let who =
                            voice_name(&detail.voices, &t.speaker_label, language() == "es");
                        format!("**{who}** [{}] {}\n\n", clock(t.start_ms), t.text)
                    })
                    .collect();
                fs::write(dir.join("transcript.md"), lines)?;
            }
        }
        if kinds.summaries && detail.summary.is_some() {
            fs::write(dir.join("summary.md"), summary(&detail))?;
        }
    }
    if kinds.corrections {
        fs::write(partial.join("corrections.json"), json(&all))?;
    }
    fs::write(partial.join("index.md"), index)?;
    Ok(listed.len())
}

fn json(value: &impl Serialize) -> String {
    serde_json::to_string_pretty(value).expect("export rows always serialize")
}

fn local(ms: u64) -> DateTime<Local> {
    DateTime::from_timestamp_millis(ms as i64)
        .unwrap_or_default()
        .with_timezone(&Local)
}

/// `2026-12-03 1401 Weekly sync`, without what Windows refuses in a name.
fn folder_name(detail: &Detail) -> String {
    let l = &detail.listed;
    let title: String = l
        .title
        .as_deref()
        .unwrap_or(&l.context)
        .chars()
        .map(|c| {
            if FORBIDDEN.contains(&c) || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .take(80)
        .collect();
    let stamp = local(l.started_at_ms).format("%Y-%m-%d %H%M");
    // Windows drops a name's trailing dots and spaces: two titles differing only there would share a folder.
    format!("{stamp} {}", title.trim())
        .trim_end_matches(['.', ' '])
        .to_string()
}

fn unused(used: &mut HashSet<String>, name: String) -> String {
    let mut candidate = name.clone();
    let mut n = 2;
    while !used.insert(candidate.to_lowercase()) {
        candidate = format!("{name} ({n})");
        n += 1;
    }
    candidate
}

fn clock(ms: u64) -> String {
    let s = ms / 1000;
    format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
}

fn summary(detail: &Detail) -> String {
    let title = detail
        .listed
        .title
        .as_deref()
        .unwrap_or(&detail.listed.context);
    let mut out = format!("# {title}\n\n");
    if let Some(abstract_text) = &detail.listed.abstract_text {
        out += &format!("> {abstract_text}\n\n");
    }
    // Claude names voices by their labels: the export names them as the app does.
    let spanish = detail.summary_in_spanish().unwrap_or(language() == "es");
    let named = |said: &str| with_voice_names(said, &detail.voices, spanish);
    out += &named(detail.summary.as_deref().unwrap_or_default());
    out += "\n";
    let section = |out: &mut String, key: &str, items: Vec<String>| {
        if !items.is_empty() {
            *out += &format!("\n## {}\n\n", text(&format!("meetings.note.{key}")));
            for item in items {
                *out += &format!("- {item}\n");
            }
        }
    };
    let decisions = detail
        .decisions
        .iter()
        .map(|d| named(&d.statement))
        .collect();
    section(&mut out, "decisions", decisions);
    let tasks = detail
        .actions
        .iter()
        .map(|a| match &a.due_date {
            Some(due) => format!("{} ({due})", named(&a.statement)),
            None => named(&a.statement),
        })
        .collect();
    section(&mut out, "tasks", tasks);
    let questions = detail
        .open_questions
        .iter()
        .map(|q| named(&q.question))
        .collect();
    section(&mut out, "questions", questions);
    out
}
