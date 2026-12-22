//! `SpeechToText` with whisper.cpp on the CPU. The model is loaded only while dictating and
//! released after `IDLE`, so it doesn't count against the RAM at rest (RNF-02).

pub mod model;
pub mod pack;
pub mod server;

use std::path::{Path, PathBuf};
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
/// Loudness is measured over 20 ms frames; a frame 30 dB under the loudest one counts as silence.
const FRAME: usize = 320;
const SILENCE: f32 = 0.001;
/// Kept around the speech so a soft first or last sound isn't cut.
const MARGIN: usize = 3_200;

pub struct WhisperStt {
    model: Mutex<PathBuf>,
    /// The loaded model, as one state reused by every transcription (it keeps its context alive), with the file
    /// it came from. A state per call allocated ~650 MB again each time.
    loaded: Arc<Mutex<Option<(PathBuf, WhisperState)>>>,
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

    /// Loads `model` ahead of a transcription with it.
    pub fn prepare_with(&self, model: &Path) -> Result<(), PortError> {
        self.with_model(model, |_| Ok(()))
    }

    /// Transcribes with `model` rather than the one chosen in Settings, and says which of `languages` it heard: the
    /// bar's dictation runs `small` whatever the choice, and keeps the language of its first passes for the next ones.
    pub fn transcribe_with(
        &self,
        model: &Path,
        samples: &[f32],
        languages: &[&str],
    ) -> Result<(String, String), PortError> {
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
        let mut audio = trim_silence(samples).to_vec();
        if audio.len() < MIN_SAMPLES {
            audio.resize(MIN_SAMPLES, 0.0);
        }
        self.with_model(model, |state| {
            let text = run(state, &audio, first)?;
            if others.is_empty() {
                return Ok((text, first.to_string()));
            }
            // Only after a first pass: language detection then reuses its short encoder window
            // (whisper.cpp offers no other way), instead of encoding 30 s.
            match most_likely(state, languages)? {
                language if language == *first => Ok((text, language.to_string())),
                language => Ok((run(state, &audio, language)?, language.to_string())),
            }
        })
    }

    fn with_model<T>(
        &self,
        path: &Path,
        run: impl FnOnce(&mut WhisperState) -> Result<T, PortError>,
    ) -> Result<T, PortError> {
        let mut loaded = self.loaded.lock().unwrap();
        if loaded.as_ref().is_some_and(|(file, _)| file != path) {
            loaded.take();
        }
        if loaded.is_none() {
            let mut parameters = WhisperContextParameters::default();
            // Faster on the CPU too, and nothing here needs DTW timestamps.
            parameters.flash_attn(true);
            let context = WhisperContext::new_with_params(path, parameters).map_err(failed)?;
            *loaded = Some((path.to_path_buf(), context.create_state().map_err(failed)?));
        }
        let result = run(&mut loaded.as_mut().expect("loaded above").1);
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
        let model = self.model.lock().unwrap().clone();
        self.prepare_with(&model)
    }

    fn transcribe(&self, samples: &[f32], languages: &[&str]) -> Result<String, PortError> {
        let model = self.model.lock().unwrap().clone();
        Ok(self.transcribe_with(&model, samples, languages)?.0)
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
    // 20 ms) plus a margin, which makes it several times faster. medium and large-v3-turbo loop on
    // the phrase until the token cap with a margin of 64; 512 keeps them correct (Spanish test set:
    // turbo WER 332% → 14%) and is still ~1.7x faster than the full window.
    params.set_audio_ctx(window(samples) as i32);
    // Speech is ~3 tokens a second; the cap stops a decoder stuck repeating itself.
    params.set_max_tokens((samples / 16_000 * 6 + 16) as i32);
    params.set_n_threads(threads() as i32);
    // The state is reused: without this the previous dictation would be the prompt of the next.
    params.set_no_context(true);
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

/// The encoder's positions for a phrase. With flash attention the decoder reads them rounded up to 256, with no mask:
/// without rounding here too, past the phrase it heard what an earlier, longer recording left in the state.
fn window(samples: usize) -> usize {
    (samples / 320 + 512).next_multiple_of(256).min(1500)
}

/// whisper.cpp's own default: more threads than this only spin for a short phrase.
fn threads() -> usize {
    thread::available_parallelism().map_or(4, |n| n.get().min(4))
}

/// The samples from 200 ms before the first loud frame to 200 ms after the last: the encoder and the decoder
/// then work only on the phrase. All-silent audio is left as it is.
fn trim_silence(samples: &[f32]) -> &[f32] {
    let loudness: Vec<f32> = samples
        .chunks(FRAME)
        .map(|frame| frame.iter().map(|s| s * s).sum::<f32>() / frame.len() as f32)
        .collect();
    let loudest = loudness.iter().copied().fold(0.0, f32::max);
    let loud = |power: &f32| *power > loudest * SILENCE;
    let (Some(first), Some(last)) = (
        loudness.iter().position(loud),
        loudness.iter().rposition(loud),
    ) else {
        return samples;
    };
    let start = (first * FRAME).saturating_sub(MARGIN);
    let end = ((last + 1) * FRAME + MARGIN).min(samples.len());
    &samples[start..end]
}

fn failed(e: whisper_rs::WhisperError) -> PortError {
    PortError::Failed(e.to_string())
}
