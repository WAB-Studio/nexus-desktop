//! Piper's voices on this PC (RF-35): studyAid's server turns a text into phoneme ids, and ONNX Runtime turns them into
//! sound here. No espeak-ng and no Piper code, which are GPL.

mod engine;
pub mod voices;

use std::collections::HashMap;
use std::path::PathBuf;

use self::engine::Engine;
use self::voices::Voices;
use crate::adapters::resident::Resident;
use crate::adapters::speaking::{Clip, PiperTurn, loud};
use crate::ports::PortError;

pub struct Piper {
    pub voices: Voices,
    /// ONNX Runtime's.
    library: PathBuf,
    /// One voice at a time.
    engine: Resident<Engine>,
}

impl Piper {
    /// `dir`: the voices'.
    pub fn new(library: PathBuf, dir: PathBuf) -> Self {
        Self {
            voices: Voices::new(dir),
            library,
            engine: Resident::default(),
        }
    }
}

impl Piper {
    /// Each turn's sound. Blocking.
    pub fn say(&self, turns: &[PiperTurn]) -> Result<Vec<Clip>, PortError> {
        let mut said: HashMap<&str, _> = HashMap::new();
        for turn in turns {
            if said.contains_key(turn.voice.as_str()) {
                continue;
            }
            let (voice, file) = (self.voices.find(&turn.voice))
                .ok_or_else(|| PortError::Unavailable("the voice is not here".into()))?;
            // All that a voice says at once: only one is loaded.
            let its = turns.iter().filter(|other| other.voice == turn.voice);
            let clips = self.engine.with(
                |engine| engine.file == file,
                || Engine::load(&self.library, &file),
                |engine| {
                    its.map(|turn| {
                        let mut samples = Vec::new();
                        for ids in &turn.sentences {
                            samples.extend(loud(engine.say(&voice, ids)?));
                        }
                        let rate = voice.rate;
                        Ok(Clip { rate, samples })
                    })
                    .collect::<Result<Vec<_>, PortError>>()
                },
            )?;
            said.insert(&turn.voice, clips.into_iter());
        }
        let clip = |turn: &PiperTurn| said.get_mut(turn.voice.as_str()).and_then(Iterator::next);
        let clips = turns.iter().map(clip).collect::<Option<_>>();
        Ok(clips.expect("each turn was said above"))
    }
}
