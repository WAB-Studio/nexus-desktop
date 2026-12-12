//! Meetings processed before the meetings store (folders with `summary.json`, `transcript.md` and
//! `speakers.json`) move into it once, on start; their folders stay as they are. A meeting already in
//! the store is skipped, so this runs on every start at no cost.
//!
//! What moves: the turns from Deepgram's kept results (`app.json`, `mic.json`; without RF-29's sorting of
//! the user's lines between meetings held at once), the files as artifacts, the title, the summary with
//! the old decisions and tasks written into it (they cite no turn, so they can't be items), the #tags as
//! labels and the voice names.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::Deserialize;

use super::artifacts;
use super::manifest::{self, Manifest};
use super::model::{Extraction, ExtractionRun, ME, OTHERS, Transcription, Turn, speaker_label};
use super::recorder::Channel;
use super::tombstone;
use super::transcript;
use crate::adapters::deepgram;
use crate::i18n::text_in;
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::transcription::Utterance;

const PROMPT_VERSION: &str = "nexus-folder";

/// The old `summary.json`.
#[derive(Deserialize)]
struct Summary {
    language: String,
    title: String,
    summary: String,
    decisions: Vec<Decision>,
    tasks: Vec<Task>,
    tags: Vec<String>,
}

#[derive(Deserialize)]
struct Decision {
    what: String,
    who: String,
}

#[derive(Deserialize)]
struct Task {
    who: String,
    what: String,
    when: String,
}

pub fn folders(root: &Path, store: &dyn MeetingStore) {
    // A deleted meeting's folder left behind is never moved back in.
    tombstone::sweep(root, store);
    for (dir, m) in manifest::all(root) {
        let Some(summary) = read::<Summary>(&dir, "summary.json") else {
            continue; // not processed: processing makes its row
        };
        match store.exists(m.id) {
            Ok(false) => {}
            Ok(true) => continue,
            Err(e) => {
                log::warn!("old meetings not moved to the store: {e}");
                return;
            }
        }
        match import(&dir, &m, &summary, store) {
            Ok(()) => log::info!("meeting {} moved to the store", m.id),
            Err(e) => {
                log::warn!("meeting {} not moved to the store: {e}", m.id);
                // Half a move would hide the rest next time.
                if let Err(e) = store.delete(m.id) {
                    log::warn!("meeting {}: its half-moved row not deleted: {e}", m.id);
                }
            }
        }
    }
}

fn import(
    dir: &Path,
    m: &Manifest,
    summary: &Summary,
    store: &dyn MeetingStore,
) -> Result<(), PortError> {
    store.begin(&manifest::new_meeting(m))?;
    if m.ended_at_ms.is_some() {
        store.end(m.id, manifest::length(m))?;
    }
    let heard = |channel: Channel| -> Vec<Utterance> {
        read(dir, &format!("{}.json", channel.name())).unwrap_or_default()
    };
    let turns = transcript::lines(&heard(Channel::App), &heard(Channel::Mic))
        .into_iter()
        .enumerate()
        .map(|(ordinal, l)| Turn {
            ordinal: ordinal as u32,
            channel: Some(l.channel),
            speaker_label: l.speaker,
            start_ms: l.start_ms,
            end_ms: l.end_ms,
            text: l.text,
            confidence: None,
        })
        .collect();
    let files = artifacts::of(dir).map_err(transcript::disk)?;
    store.save_transcription(
        m.id,
        &Transcription {
            language: m.language.clone().unwrap_or_else(|| "multi".into()),
            model: deepgram::MODEL.into(),
            audio_sha256: artifacts::audio_sha256(&files),
            artifacts: files,
            turns,
        },
    )?;
    let run = ExtractionRun {
        model: None,
        prompt_version: PROMPT_VERSION,
        input_hash: artifacts::hex(summary.summary.as_bytes()),
        mended: Vec::new(),
    };
    let extraction = Extraction {
        abstract_text: String::new(),
        title: Some(summary.title.clone()),
        summary: body(summary),
        decisions: Vec::new(),
        actions: Vec::new(),
        open_questions: Vec::new(),
        labels: summary.tags.clone(),
    };
    store.save_extraction(m.id, &run, &extraction)?;
    let names: BTreeMap<String, String> =
        read::<BTreeMap<String, String>>(dir, "speakers.json").unwrap_or_default();
    let voices = names
        .into_iter()
        .filter_map(|(voice, name)| Some((voice_label(&voice)?, name)))
        .collect();
    store.set_voices(m.id, &voices)
}

/// The summary, then its decisions and tasks as lists.
fn body(summary: &Summary) -> String {
    let spanish = summary.language == "es";
    let heading = |key: &str| text_in(spanish, &format!("meetings.note.{key}"));
    let mut body = summary.summary.trim().to_string();
    if !summary.decisions.is_empty() {
        body += &format!("\n\n## {}\n", heading("decisions"));
        for d in &summary.decisions {
            body += &format!("\n- {} — {}", d.what, d.who);
        }
    }
    if !summary.tasks.is_empty() {
        body += &format!("\n\n## {}\n", heading("tasks"));
        for t in &summary.tasks {
            let when = if t.when.trim().is_empty() {
                String::new()
            } else {
                format!(" ({})", t.when.trim())
            };
            body += &format!("\n- {}: {}{when}", t.who, t.what);
        }
    }
    body
}

/// The old voice names (`me`, `speaker 2`) as labels (`ch1:speaker_0`, `ch0:speaker_1`).
fn voice_label(voice: &str) -> Option<String> {
    if voice == "me" {
        return Some(ME.into());
    }
    let n: u32 = voice.strip_prefix("speaker ")?.parse().ok()?;
    Some(speaker_label(OTHERS, n.checked_sub(1)?))
}

fn read<T: for<'de> Deserialize<'de>>(dir: &Path, name: &str) -> Option<T> {
    serde_json::from_slice(&fs::read(dir.join(name)).ok()?).ok()
}
