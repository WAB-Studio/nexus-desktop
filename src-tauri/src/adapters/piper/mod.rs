//! Piper's voices on this PC (RF-35): studyAid's server turns a text into phoneme ids, and ONNX Runtime turns them into
//! sound here. No espeak-ng and no Piper code, which are GPL. What was said once is kept as FLAC, up to `MOST_KEPT`.

mod engine;
pub mod voices;

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use serde::Deserialize;

use self::engine::Engine;
use self::voices::{Voices, safe};
use crate::adapters::resident::Resident;
use crate::modules::meetings::flac;
use crate::ports::PortError;

/// Between two people's turns: enough to hear that someone else speaks.
const TURN_PAUSE_SECONDS: f64 = 0.4;
const MOST_KEPT: u64 = 500 * 1024 * 1024;

/// What to say, as the server answers it (`app/shared/speech.ts`).
#[derive(Debug, Clone, Deserialize)]
pub struct Recipe {
    /// The same for the same sound.
    pub key: String,
    pub turns: Vec<Turn>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Turn {
    pub voice: String,
    /// Each sentence's phoneme ids.
    pub sentences: Vec<Vec<i64>>,
}

#[derive(Debug, thiserror::Error)]
pub enum SpeakError {
    /// Its download is under way, or could not be made.
    #[error("a voice is not on this PC yet")]
    NotHere,
    #[error(transparent)]
    Failed(#[from] PortError),
}

/// A sound kept.
pub struct Sound {
    pub file: PathBuf,
    pub seconds: f64,
}

pub struct Piper {
    pub voices: Voices,
    /// ONNX Runtime's.
    library: PathBuf,
    spoken: PathBuf,
    /// One voice at a time.
    engine: Resident<Engine>,
    /// Two asking for the same sound: the second one finds it made.
    making: Mutex<()>,
}

impl Piper {
    /// `dir`: studyAid's folder in the app's data.
    pub fn new(library: PathBuf, dir: &Path) -> Self {
        Self {
            voices: Voices::new(dir.join("voices")),
            library,
            spoken: dir.join("spoken"),
            engine: Resident::default(),
            making: Mutex::new(()),
        }
    }

    /// A sound made before.
    pub fn kept(&self, key: &str) -> Option<Sound> {
        let file = self.spoken.join(format!("{key}.flac"));
        let seconds = safe(key).then(|| seconds(&file))??;
        Some(Sound { file, seconds })
    }

    /// The recipe's sound, made now unless it was before. Blocking.
    pub fn speak(&self, recipe: &Recipe) -> Result<Sound, SpeakError> {
        let _making = self.making.lock().unwrap();
        if let Some(sound) = self.kept(&recipe.key) {
            // The last to go: it is in use.
            if let Ok(file) = File::options().append(true).open(&sound.file) {
                let _ = file.set_modified(SystemTime::now());
            }
            return Ok(sound);
        }
        let failed = |why: &str| PortError::Failed(format!("studyAid's voice: {why}"));
        if !safe(&recipe.key) || !recipe.turns.iter().any(|turn| !turn.sentences.is_empty()) {
            return Err(failed("nothing to say").into());
        }
        let (rate, samples) = self.say(&recipe.turns)?;
        fs::create_dir_all(&self.spoken).map_err(|e| failed(&e.to_string()))?;
        let part = self.spoken.join(format!("{}.part", recipe.key));
        let file = self.spoken.join(format!("{}.flac", recipe.key));
        let samples = samples.into_iter().map(|s| (s * 32_767.0) as i16);
        flac::write(&part, 1, rate, samples)
            .and_then(|_| fs::rename(&part, &file))
            .map_err(|e| failed(&e.to_string()))?;
        self.forget_oldest();
        self.kept(&recipe.key)
            .ok_or_else(|| failed("its sound can't be read").into())
    }

    /// The turns one after the other, at the rate of the first one's voice.
    fn say(&self, turns: &[Turn]) -> Result<(usize, Vec<f32>), SpeakError> {
        let mut said: HashMap<&str, Vec<Vec<f32>>> = HashMap::new();
        let mut rates = HashMap::new();
        for turn in turns {
            if said.contains_key(turn.voice.as_str()) {
                continue;
            }
            let (voice, file) = self.voices.find(&turn.voice).ok_or(SpeakError::NotHere)?;
            rates.insert(turn.voice.as_str(), voice.rate);
            // All that a voice says at once: only one is loaded.
            let its = turns.iter().filter(|other| other.voice == turn.voice);
            let turns = self.engine.with(
                |engine| engine.file == file,
                || Engine::load(&self.library, &file),
                |engine| {
                    its.map(|turn| {
                        let mut samples = Vec::new();
                        for ids in &turn.sentences {
                            samples.extend(loud(engine.say(&voice, ids)?));
                        }
                        Ok(samples)
                    })
                    .collect::<Result<Vec<_>, PortError>>()
                },
            )?;
            said.insert(&turn.voice, turns);
        }
        let rate = rates[turns[0].voice.as_str()];
        let mut joined = Vec::new();
        let mut said: HashMap<_, _> = (said.into_iter())
            .map(|(voice, turns)| (voice, turns.into_iter()))
            .collect();
        for (at, turn) in turns.iter().enumerate() {
            if at > 0 {
                let pause = (rate as f64 * TURN_PAUSE_SECONDS) as usize;
                joined.resize(joined.len() + pause, 0.0);
            }
            let voice = turn.voice.as_str();
            let samples = said.get_mut(voice).and_then(Iterator::next);
            let samples = samples.expect("each turn was said above");
            joined.extend(at_rate(samples, rates[voice], rate));
        }
        Ok((rate, joined))
    }

    /// All that was said. Blocking: a sound being made ends first.
    pub fn forget_spoken(&self) {
        let _making = self.making.lock().unwrap();
        if self.spoken.exists()
            && let Err(e) = fs::remove_dir_all(&self.spoken)
        {
            log::warn!("studyAid's sounds not deleted: {e}");
        }
    }

    fn forget_oldest(&self) {
        let mut files: Vec<_> = (fs::read_dir(&self.spoken).into_iter().flatten().flatten())
            .filter_map(|entry| {
                let of = entry.metadata().ok()?;
                Some((of.modified().ok()?, of.len(), entry.path()))
            })
            .collect();
        files.sort();
        let mut size: u64 = files.iter().map(|(_, size, _)| size).sum();
        for (_, its, file) in files {
            if size <= MOST_KEPT {
                return;
            }
            // One being played stays for the next time.
            if fs::remove_file(file).is_ok() {
                size -= its;
            }
        }
    }
}

/// A sentence at full loudness, whatever the voice's own.
fn loud(mut samples: Vec<f32>) -> Vec<f32> {
    let loudest = samples.iter().fold(0.0f32, |most, s| most.max(s.abs()));
    if loudest > 1e-8 {
        samples.iter_mut().for_each(|s| *s /= loudest);
    }
    samples
}

/// The same sound with `to` samples a second, each on the line between its two neighbours.
fn at_rate(samples: Vec<f32>, from: usize, to: usize) -> Vec<f32> {
    if from == to {
        return samples;
    }
    let step = from as f64 / to as f64;
    (0..(samples.len() as f64 / step).ceil() as usize)
        .map(|n| {
            let at = n as f64 * step;
            let (left, part) = (at as usize, at.fract() as f32);
            let right = (left + 1).min(samples.len() - 1);
            samples[left] * (1.0 - part) + samples[right] * part
        })
        .collect()
}

/// How long a FLAC file plays, from its header.
fn seconds(file: &Path) -> Option<f64> {
    let mut header = [0; 26];
    File::open(file).ok()?.read_exact(&mut header).ok()?;
    let of = u64::from_be_bytes(header[18..].try_into().ok()?);
    let (rate, samples) = (of >> 44, of & 0xF_FFFF_FFFF);
    (header.starts_with(b"fLaC") && rate > 0).then(|| samples as f64 / rate as f64)
}
