//! What studyAid says aloud, as sounds made on this PC (RF-35): the first engine that can say it does, and when it fails,
//! the next. What was made once is kept as FLAC, and a recording as it came, up to `MOST_KEPT`.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use crate::modules::meetings::flac;
use crate::ports::PortError;

/// Between two people's turns: enough to hear that someone else speaks.
const TURN_PAUSE_SECONDS: f64 = 0.4;
const MOST_KEPT: u64 = 500 * 1024 * 1024;
const FLAC: (&str, &str) = ("flac", "audio/flac");
/// What a recording may be, by its file's extension.
const RECORDED: [(&str, &str); 4] = [
    ("mp3", "audio/mpeg"),
    ("ogg", "audio/ogg"),
    ("wav", "audio/wav"),
    FLAC,
];

/// What to say, as the server answers it (`app/shared/speech.ts`).
#[derive(Debug, Clone, Deserialize)]
pub struct Recipe {
    /// The same for the same turns.
    pub key: String,
    pub turns: Vec<Turn>,
    /// A person saying them, from the bank: what sounds, when it can be had.
    pub recording: Option<Recording>,
}

/// The same words for each engine.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Turn {
    /// Piper's, or empty when it has none for the language.
    pub voice: String,
    /// Each sentence's phoneme ids, for Piper.
    pub sentences: Vec<Vec<i64>>,
    /// Absent when Qwen does not speak the language.
    pub qwen: Option<Spoken>,
}

/// For Qwen.
#[derive(Debug, Clone, Deserialize)]
pub struct Spoken {
    pub voice: String,
    /// The SHA-256 of the clip that voice is cloned from.
    pub clip: String,
    pub text: String,
    /// BCP-47.
    pub language: String,
    /// `None`: the model's own.
    pub temperature: Option<f32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Recording {
    pub id: String,
    pub credit: Credit,
}

/// Who speaks in a recording, for the page to say.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Credit {
    pub speaker: String,
    pub licence: Option<String>,
    pub url: String,
}

#[derive(Debug, thiserror::Error)]
pub enum SpeakError {
    /// Its download is under way, or could not be made.
    #[error("a voice is not on this PC yet")]
    NotHere,
    #[error(transparent)]
    Failed(#[from] PortError),
}

/// Samples from -1 to 1, so many a second.
#[derive(Debug, Clone, Default)]
pub struct Clip {
    pub rate: usize,
    pub samples: Vec<f32>,
}

/// Something that turns text into sound on this PC.
pub trait Engine: Send + Sync {
    /// In the names of what it made.
    fn name(&self) -> &'static str;
    /// It is here, it is the one to use and it speaks these turns.
    fn can(&self, turns: &[Turn]) -> bool;
    /// Each turn's sound. Blocking.
    fn say(&self, turns: &[Turn]) -> Result<Vec<Clip>, SpeakError>;
}

/// A sound kept.
#[derive(Debug, Clone, PartialEq)]
pub struct Sound {
    /// Its file's.
    pub name: String,
    pub kind: &'static str,
    pub bytes: Vec<u8>,
}

pub struct Speaker {
    /// The best first.
    engines: Vec<Arc<dyn Engine>>,
    dir: PathBuf,
    /// Two asking for the same sound: the second one finds it made.
    making: Mutex<()>,
}

impl Speaker {
    /// `dir`: where the sounds are kept.
    pub fn new(engines: Vec<Arc<dyn Engine>>, dir: PathBuf) -> Self {
        Self {
            engines,
            dir,
            making: Mutex::new(()),
        }
    }

    /// The turns' sound, made now unless it was before. Blocking.
    pub fn speak(&self, recipe: &Recipe) -> Result<Sound, SpeakError> {
        if !safe(&recipe.key) {
            return Err(PortError::Failed("studyAid's voice: nothing to say".into()).into());
        }
        let _making = self.making.lock().unwrap();
        let mut error = SpeakError::NotHere;
        for engine in &self.engines {
            if !engine.can(&recipe.turns) {
                continue;
            }
            if let Some(sound) = self.made_by(engine.as_ref(), recipe) {
                return Ok(sound);
            }
            let made = engine.say(&recipe.turns);
            match made.and_then(|turns| self.keep_said(engine.as_ref(), recipe, turns)) {
                Ok(sound) => return Ok(sound),
                Err(e) => {
                    log::info!("studyAid's voice: {} did not say it: {e}", engine.name());
                    error = e;
                }
            }
        }
        Err(error)
    }

    /// The turns' sound, if `engine` made it before.
    pub fn made_by(&self, engine: &dyn Engine, recipe: &Recipe) -> Option<Sound> {
        self.kept(&name_of(engine, recipe))
    }

    /// Keeps what `engine` said ahead, all of it or nothing: what is heard together is said by one voice. Nothing if it is
    /// not `wanted` any more, or another engine has said some of it meanwhile. Blocking.
    pub fn keep_ahead(
        &self,
        engine: &dyn Engine,
        said: Vec<(Recipe, Vec<Clip>)>,
        wanted: impl FnOnce() -> bool,
    ) -> Result<(), SpeakError> {
        let _making = self.making.lock().unwrap();
        let mut others = (self.engines.iter()).filter(|other| other.name() != engine.name());
        let heard = others.any(|other| {
            let made = |(recipe, _): &_| self.made_by(other.as_ref(), recipe).is_some();
            said.iter().any(made)
        });
        if heard || !wanted() {
            return Ok(());
        }
        for (recipe, turns) in said {
            self.keep_said(engine, &recipe, turns)?;
        }
        Ok(())
    }

    fn keep_said(
        &self,
        engine: &dyn Engine,
        recipe: &Recipe,
        turns: Vec<Clip>,
    ) -> Result<Sound, SpeakError> {
        let Clip { rate, samples } = joined(turns);
        let samples = samples.into_iter().map(|s| (s * 32_767.0) as i16);
        self.keep(&name_of(engine, recipe), |part| {
            flac::write(part, 1, rate, samples).map(|_| ())
        })
    }

    /// Recording `id`, if it was fetched before.
    pub fn recorded(&self, id: &str) -> Option<Sound> {
        RECORDED
            .iter()
            .find_map(|(extension, _)| self.kept(&format!("{id}.{extension}")))
    }

    /// Keeps recording `id` as it came: many of their licences allow nothing else. `None` when it is no sound.
    pub fn keep_recorded(&self, id: &str, kind: &str, bytes: &[u8]) -> Option<Sound> {
        let (extension, _) = RECORDED.iter().find(|(_, its)| *its == kind)?;
        let kept = safe(id).then(|| {
            let write = |part: &Path| fs::write(part, bytes);
            self.keep(&format!("{id}.{extension}"), write)
        })?;
        kept.inspect_err(|e| log::warn!("{e}")).ok()
    }

    /// A sound made or fetched before, by its `name`.
    pub fn kept(&self, name: &str) -> Option<Sound> {
        let (stem, extension) = name.rsplit_once('.')?;
        let (_, kind) = RECORDED.iter().find(|(its, _)| *its == extension)?;
        let file = stem.split('.').all(safe).then(|| self.dir.join(name))?;
        let bytes = fs::read(&file).ok()?;
        // The last to go: it is in use.
        if let Ok(file) = File::options().append(true).open(&file) {
            let _ = file.set_modified(SystemTime::now());
        }
        Some(Sound {
            name: name.into(),
            kind,
            bytes,
        })
    }

    /// `write` gets another name until it ends: a file cut halfway is never a sound.
    fn keep(
        &self,
        name: &str,
        write: impl FnOnce(&Path) -> std::io::Result<()>,
    ) -> Result<Sound, SpeakError> {
        let part = self.dir.join(format!("{name}.part"));
        fs::create_dir_all(&self.dir)
            .and_then(|()| write(&part))
            .and_then(|()| fs::rename(&part, self.dir.join(name)))
            .map_err(|e| PortError::Failed(format!("studyAid's voice: {e}")))?;
        self.forget_oldest();
        self.kept(name)
            .ok_or_else(|| PortError::Failed("studyAid's voice: not kept".into()).into())
    }

    /// All that was said. Blocking: a sound being made ends first.
    pub fn forget(&self) {
        let _making = self.making.lock().unwrap();
        if self.dir.exists()
            && let Err(e) = fs::remove_dir_all(&self.dir)
        {
            log::warn!("studyAid's sounds not deleted: {e}");
        }
    }

    fn forget_oldest(&self) {
        let mut files: Vec<_> = (fs::read_dir(&self.dir).into_iter().flatten().flatten())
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
            // One being read stays for the next time.
            if fs::remove_file(file).is_ok() {
                size -= its;
            }
        }
    }
}

fn name_of(engine: &dyn Engine, recipe: &Recipe) -> String {
    format!("{}.{}.{}", recipe.key, engine.name(), FLAC.0)
}

/// Letters, digits, `_` and `-`: it can name a file.
pub(super) fn safe(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || "_-".contains(c))
}

/// A sentence at full loudness, whatever the voice's own.
pub(super) fn loud(mut samples: Vec<f32>) -> Vec<f32> {
    let loudest = samples.iter().fold(0.0f32, |most, s| most.max(s.abs()));
    if loudest > 1e-8 {
        samples.iter_mut().for_each(|s| *s /= loudest);
    }
    samples
}

/// The turns one after the other, at the rate of the first one.
fn joined(turns: Vec<Clip>) -> Clip {
    let rate = turns.first().map_or(0, |turn| turn.rate);
    let pause = vec![0.0; (rate as f64 * TURN_PAUSE_SECONDS) as usize];
    let turns: Vec<_> = turns.into_iter().map(|turn| at_rate(turn, rate)).collect();
    Clip {
        rate,
        samples: turns.join(&pause[..]),
    }
}

/// The same sound with `to` samples a second, each on the line between its two neighbours.
fn at_rate(Clip { rate, samples }: Clip, to: usize) -> Vec<f32> {
    if rate == to || samples.is_empty() {
        return samples;
    }
    let step = rate as f64 / to as f64;
    (0..(samples.len() as f64 / step).ceil() as usize)
        .map(|n| {
            let at = n as f64 * step;
            let (left, part) = (at as usize, at.fract() as f32);
            let right = (left + 1).min(samples.len() - 1);
            samples[left] * (1.0 - part) + samples[right] * part
        })
        .collect()
}
