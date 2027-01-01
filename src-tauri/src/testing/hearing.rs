//! The microphone and Whisper in a test run (RNF-07): the tones of the meetings instead of this PC's microphone, for
//! whoever dictates, and for studyAid the words `studyaid_say` gave, as Whisper would have heard them.

use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Manager};

use super::TestMcp;
use super::audio::ToneCapture;
use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream};
use crate::ports::speech::{Heard, Listener, SpeechToText, Word};

const RATE: f64 = 16_000.0;
const SURE: f32 = 0.95;
const UNSURE: f32 = 0.3;

/// What the student says next, and from then on.
#[derive(Clone)]
pub struct Speech {
    pub text: String,
    /// The words Whisper is not sure of.
    pub unsure: Vec<String>,
}

impl Default for Speech {
    fn default() -> Self {
        Self {
            text: "This is what the test run says aloud.".into(),
            unsure: Vec::new(),
        }
    }
}

impl Speech {
    fn heard(&self, samples: usize) -> Heard {
        let bare = |word: &str| {
            let word = word.trim_matches(|c: char| !c.is_alphanumeric());
            word.to_lowercase()
        };
        let unsure: Vec<_> = self.unsure.iter().map(|word| bare(word)).collect();
        let words = self.text.split_whitespace().enumerate();
        let words = words.map(|(i, word)| Word {
            word: format!("{}{word}", if i == 0 { "" } else { " " }),
            probability: if unsure.contains(&bare(word)) {
                UNSURE
            } else {
                SURE
            },
        });
        Heard {
            model: "small",
            text: self.text.clone(),
            words: words.collect(),
            pauses: 0,
            seconds: samples as f64 / RATE,
        }
    }
}

/// Of the test run, in its state.
#[derive(Default)]
pub struct Speaker(Mutex<Speech>);

impl Speaker {
    pub fn say(&self, speech: Speech) {
        *self.0.lock().unwrap() = speech;
    }

    fn speech(&self) -> Speech {
        self.0.lock().unwrap().clone()
    }
}

/// The microphone, or tones in a test run.
pub struct Microphone<C> {
    pub app: AppHandle,
    pub real: C,
}

impl<C: AudioCapture> AudioCapture for Microphone<C> {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        match self.app.state::<TestMcp>().testing() {
            true => ToneCapture.open(source),
            false => self.real.open(source),
        }
    }
}

/// studyAid's Whisper, or what the test run says.
pub struct Ears {
    pub app: AppHandle,
    pub real: Arc<dyn Listener>,
}

impl Ears {
    fn speech(&self) -> Option<Speech> {
        let test = self.app.state::<TestMcp>();
        test.testing().then(|| test.speaker.speech())
    }
}

impl SpeechToText for Ears {
    fn prepare(&self) -> Result<(), PortError> {
        match self.speech() {
            Some(_) => Ok(()),
            None => self.real.prepare(),
        }
    }

    fn transcribe(&self, samples: &[f32], languages: &[&str]) -> Result<String, PortError> {
        match self.speech() {
            Some(speech) => Ok(speech.text),
            None => self.real.transcribe(samples, languages),
        }
    }
}

impl Listener for Ears {
    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
        progress: &dyn Fn(u8),
    ) -> Result<Heard, PortError> {
        match self.speech() {
            Some(speech) => Ok(speech.heard(samples.len())),
            None => self.real.words(samples, language, prompt, progress),
        }
    }
}
