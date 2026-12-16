//! RF-56's confirmation: each detection's 2 s also go through the bar's local Whisper before the bar shows. Its
//! dictation records from the detection on, but the bar opens only once Whisper heard "Nexus"; if it didn't (a fan,
//! music, someone else) the dictation is dropped and nothing shows. If Whisper can't run, the bar opens. Each check is
//! kept on this PC only, in the app data's `wake-shadow`: the clip as a WAV and one JSON line per detection and per
//! outcome (`log.jsonl`), the last `KEEP` clips at most.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use hound::{SampleFormat, WavSpec, WavWriter};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

const DIR: &str = "wake-shadow";
const KEEP: usize = 300;
/// What Whisper writes for "Nexus", in English or Spanish ears: "Nexus", "Nexo", "Nexos", "Neksus"...
const HEARD_AS: &[&str] = &[
    "nexus", "nexo", "nexos", "nexis", "neksus", "nexxus", "nexas",
];

/// A detection's id: its time, in ms since the epoch.
pub fn id() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as u64)
}

/// What Whisper hears in `clip`, off the listener's thread: `decided` runs with `true` when the bar should open
/// ("Nexus", or Whisper failed) and `false` when it shouldn't. The clip and the answer are saved.
pub fn check(
    app: &AppHandle,
    id: u64,
    score: f32,
    clip: Vec<i16>,
    decided: impl FnOnce(&AppHandle, bool) + Send + 'static,
) {
    let Ok(dir) = app.path().app_data_dir().map(|dir| dir.join(DIR)) else {
        return;
    };
    let app = app.clone();
    thread::spawn(move || {
        let started = Instant::now();
        let samples: Vec<f32> = clip.iter().map(|&s| f32::from(s) / 32768.0).collect();
        // English only: one pass, no language detection, for a phrase said in English.
        let heard = crate::dictation::transcribe_clip(&app, &samples, &["en"]);
        let ms = started.elapsed().as_millis() as u64;
        let line = match &heard {
            Ok(text) => {
                json!({ "id": id, "score": score, "text": text, "wouldOpen": says_nexus(text), "ms": ms })
            }
            Err(e) => json!({ "id": id, "score": score, "error": e, "ms": ms }),
        };
        if let Err(e) = save(&dir, id, &clip, &line) {
            log::warn!("wake shadow not saved: {e}");
        }
        match heard {
            Ok(text) if says_nexus(&text) => {
                log::info!("wake confirm: Whisper heard Nexus in {ms} ms, the bar opens");
                decided(&app, true);
            }
            Ok(_) => {
                log::info!(
                    "wake confirm: Whisper did not hear Nexus in {ms} ms, the bar stays hidden"
                );
                decided(&app, false);
            }
            Err(e) => {
                log::warn!("wake confirm: Whisper failed, the bar opens: {e}");
                decided(&app, true);
            }
        }
    });
}

/// How detection `id` ended: `"text"` (its dictation gave text) or `"cancelled"`, `after_ms` from the detection.
pub fn outcome(app: &AppHandle, id: u64, outcome: &str, after_ms: u64) {
    let Ok(dir) = app.path().app_data_dir().map(|dir| dir.join(DIR)) else {
        return;
    };
    let line = json!({ "id": id, "outcome": outcome, "afterMs": after_ms });
    if let Err(e) = fs::create_dir_all(&dir).and_then(|()| append(&dir, &line)) {
        log::warn!("wake shadow outcome not saved: {e}");
    }
}

fn says_nexus(text: &str) -> bool {
    let letters: String = text
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphabetic() { c } else { ' ' })
        .collect();
    letters
        .split_whitespace()
        .any(|word| HEARD_AS.contains(&word))
}

fn save(dir: &Path, id: u64, clip: &[i16], line: &Value) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    let spec = WavSpec {
        channels: 1,
        sample_rate: 16_000,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };
    let mut wav =
        WavWriter::create(dir.join(format!("{id}.wav")), spec).map_err(std::io::Error::other)?;
    for &sample in clip {
        wav.write_sample(sample).map_err(std::io::Error::other)?;
    }
    wav.finalize().map_err(std::io::Error::other)?;
    append(dir, line)?;
    prune(dir)
}

fn append(dir: &Path, line: &Value) -> std::io::Result<()> {
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("log.jsonl"))?;
    writeln!(file, "{line}")
}

/// Only the last `KEEP` clips stay; the log keeps every line.
fn prune(dir: &Path) -> std::io::Result<()> {
    let mut clips: Vec<PathBuf> = fs::read_dir(dir)?
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| path.extension().is_some_and(|ext| ext == "wav"))
        .collect();
    if clips.len() <= KEEP {
        return Ok(());
    }
    clips.sort();
    for old in &clips[..clips.len() - KEEP] {
        fs::remove_file(old)?;
    }
    Ok(())
}
