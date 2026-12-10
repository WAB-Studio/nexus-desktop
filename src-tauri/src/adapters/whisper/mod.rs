//! `SpeechToText` with whisper.cpp on the CPU. The model is loaded only while dictating and
//! released after `IDLE`, so it doesn't count against the RAM at rest (RNF-02).

pub mod model;

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperState,
};

use crate::ports::PortError;
use crate::ports::speech::SpeechToText;

const IDLE: Duration = Duration::from_secs(60);
/// whisper.cpp returns nothing for less than a second of audio: shorter clips get silence.
const MIN_SAMPLES: usize = 17_600;

pub struct WhisperStt {
    model: Mutex<PathBuf>,
    /// The loaded context with the file it came from.
    loaded: Arc<Mutex<Option<(PathBuf, WhisperContext)>>>,
    /// Bumped on every use: a release timer only fires if nothing used the model after it.
    uses: Arc<AtomicU64>,
}

impl WhisperStt {
    pub fn new(model: PathBuf) -> Self {
        // whisper.cpp logs to stderr; this sends it through `log` instead.
        whisper_rs::install_logging_hooks();
        Self {
            model: Mutex::new(model),
            loaded: Arc::default(),
            uses: Arc::default(),
        }
    }

    /// Another model file (Settings, RF-40). Never waits for a transcription under way (Settings calls it on the
    /// main thread): the next use finds the loaded one is another file and swaps it.
    pub fn set_model(&self, path: PathBuf) {
        *self.model.lock().unwrap() = path;
        if let Ok(mut loaded) = self.loaded.try_lock() {
            loaded.take();
        }
    }

    fn with_model<T>(
        &self,
        run: impl FnOnce(&WhisperContext) -> Result<T, PortError>,
    ) -> Result<T, PortError> {
        let mut loaded = self.loaded.lock().unwrap();
        let path = self.model.lock().unwrap().clone();
        if loaded.as_ref().is_some_and(|(file, _)| *file != path) {
            loaded.take();
        }
        if loaded.is_none() {
            let mut parameters = WhisperContextParameters::default();
            // Faster on the CPU too, and nothing here needs DTW timestamps.
            parameters.flash_attn(true);
            let context = WhisperContext::new_with_params(&path, parameters).map_err(failed)?;
            *loaded = Some((path, context));
        }
        let result = run(&loaded.as_ref().expect("loaded above").1);
        drop(loaded);
        self.release_later();
        result
    }

    fn release_later(&self) {
        let this_use = self.uses.fetch_add(1, Ordering::SeqCst) + 1;
        let (uses, loaded) = (self.uses.clone(), self.loaded.clone());
        thread::spawn(move || {
            thread::sleep(IDLE);
            if uses.load(Ordering::SeqCst) == this_use {
                loaded.lock().unwrap().take();
            }
        });
    }
}

impl SpeechToText for WhisperStt {
    fn prepare(&self) -> Result<(), PortError> {
        self.with_model(|_| Ok(()))
    }

    fn transcribe(&self, samples: &[f32], languages: &[&str]) -> Result<String, PortError> {
        // A tag Whisper doesn't know (studyAid's page sends its own) would decode as nonsense: it detects instead.
        // One with a NUL would panic inside whisper-rs, which aborts the app.
        let known: Vec<&str> = languages
            .iter()
            .copied()
            .filter(|language| {
                !language.contains('\0') && whisper_rs::get_lang_id(language).is_some()
            })
            .collect();
        let languages = match known.is_empty() {
            true => &["auto"][..],
            false => &known[..],
        };
        let [first, others @ ..] = languages else {
            return Err(PortError::Failed("no language to transcribe in".into()));
        };
        let mut audio = samples.to_vec();
        if audio.len() < MIN_SAMPLES {
            audio.resize(MIN_SAMPLES, 0.0);
        }
        self.with_model(|context| {
            let mut state = context.create_state().map_err(failed)?;
            let text = run(&mut state, &audio, first)?;
            if others.is_empty() {
                return Ok(text);
            }
            // Only after a first pass: language detection then reuses its short encoder window
            // (whisper.cpp offers no other way), instead of encoding 30 s.
            match most_likely(&state, languages)? {
                language if language == *first => Ok(text),
                language => run(&mut state, &audio, language),
            }
        })
    }
}

fn run(state: &mut WhisperState, audio: &[f32], language: &str) -> Result<String, PortError> {
    state
        .full(params(language, audio.len()), audio)
        .map_err(failed)?;
    let mut text = String::new();
    for segment in state.as_iter() {
        text.push_str(&segment.to_str_lossy().map_err(failed)?);
    }
    Ok(text.trim().to_string())
}

/// The most likely of `languages`. Whisper's own detection picks among ~100 languages and on a
/// short phrase often lands on a neighbour (Spanish heard as Portuguese or Galician).
fn most_likely<'a>(state: &WhisperState, languages: &[&'a str]) -> Result<&'a str, PortError> {
    let (_, probabilities) = state.lang_detect(0, threads()).map_err(failed)?;
    let probability = |language: &str| {
        whisper_rs::get_lang_id(language).map_or(0.0, |id| probabilities[id as usize])
    };
    Ok(languages
        .iter()
        .copied()
        .max_by(|a, b| probability(a).total_cmp(&probability(b)))
        .expect("at least one language"))
}

/// One short phrase: a single segment, no timestamps, no "[music]"-like tokens.
fn params(language: &str, samples: usize) -> FullParams<'_, '_> {
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(Some(language));
    // The encoder sees 30 s by default; a phrase needs only its own length (one position per
    // 20 ms) plus a margin, which makes it several times faster.
    params.set_audio_ctx((samples / 320 + 64).min(1500) as i32);
    // Speech is ~3 tokens a second; the cap stops a decoder stuck repeating itself.
    params.set_max_tokens((samples / 16_000 * 6 + 16) as i32);
    params.set_n_threads(threads() as i32);
    params.set_no_timestamps(true);
    params.set_single_segment(true);
    params.set_suppress_nst(true);
    // No retries at higher temperatures: on a phrase in the other language they cost seconds.
    params.set_temperature_inc(0.0);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_special(false);
    params.set_print_timestamps(false);
    params
}

fn threads() -> usize {
    thread::available_parallelism().map_or(4, |n| n.get().min(8))
}

fn failed(e: whisper_rs::WhisperError) -> PortError {
    PortError::Failed(e.to_string())
}
