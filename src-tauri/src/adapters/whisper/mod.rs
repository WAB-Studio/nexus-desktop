//! Whisper on the CPU, with whisper.cpp. The model is loaded only while it is used (RNF-02).

pub mod model;
pub mod pack;
pub mod server;
mod words;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;

use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperState,
    WhisperTokenId,
};

use self::model::WhisperModel;
use super::resident::Resident;
use crate::ports::PortError;
use crate::ports::speech::{Heard, Hearing, Listener};

/// whisper.cpp returns nothing for less than a second of audio: shorter clips get silence.
const MIN_SAMPLES: usize = 17_600;
/// Loudness is measured over 20 ms frames; a frame 30 dB under the loudest one counts as silence.
const FRAME: usize = 320;
const SILENCE: f32 = 0.001;
/// Kept around the speech so a soft first or last sound isn't cut.
const MARGIN: usize = 3_200;
/// More than this only spins for a short phrase: whisper.cpp's own default.
const PHRASE_THREADS: usize = 4;
/// The large models are almost twice as fast with these.
const WORDS_THREADS: usize = 8;

pub struct WhisperStt {
    model: Mutex<PathBuf>,
    loaded: Resident<Loaded>,
}

/// A model as one state reused by every transcription (it keeps its context alive): a state per call allocated
/// ~650 MB again each time.
struct Loaded {
    file: PathBuf,
    state: WhisperState,
    /// The first token that is no text.
    end: WhisperTokenId,
}

impl WhisperStt {
    pub fn new(model: PathBuf) -> Self {
        // whisper.cpp logs to stderr; this sends it through `log` instead.
        whisper_rs::install_logging_hooks();
        Self {
            model: Mutex::new(model),
            loaded: Resident::default(),
        }
    }

    /// Another model file (Settings, RF-40): the next use finds the loaded one is another file and swaps it.
    pub fn set_model(&self, path: PathBuf) {
        *self.model.lock().unwrap() = path;
    }

    /// Loads `model` ahead of a transcription with it.
    pub fn prepare_with(&self, model: &Path) -> Result<(), PortError> {
        self.with_model(model, |_| Ok(()))
    }

    /// Transcribes with `model` rather than the one chosen in Settings, and says which of `languages` it heard.
    pub fn transcribe_with(
        &self,
        model: &Path,
        samples: &[f32],
        languages: &[&str],
    ) -> Result<(String, String), PortError> {
        let known: Vec<&str> = languages
            .iter()
            .copied()
            .filter(|language| language_known(language))
            .collect();
        let languages = match known.is_empty() {
            true => &["auto"][..],
            false => &known[..],
        };
        let [first, others @ ..] = languages else {
            return Err(PortError::Failed("no language to transcribe in".into()));
        };
        let audio = phrase(samples);
        self.with_model(model, |Loaded { state, .. }| {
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
        run: impl FnOnce(&mut Loaded) -> Result<T, PortError>,
    ) -> Result<T, PortError> {
        let load = || {
            let mut parameters = WhisperContextParameters::default();
            // Faster on the CPU too, and nothing here needs DTW timestamps.
            parameters.flash_attn(true);
            let context = WhisperContext::new_with_params(path, parameters).map_err(failed)?;
            Ok(Loaded {
                file: path.to_path_buf(),
                state: context.create_state().map_err(failed)?,
                end: context.token_eot(),
            })
        };
        self.loaded.with(|loaded| loaded.file == path, load, run)
    }
}

impl Listener for WhisperStt {
    fn hearing(&self) -> Option<Hearing> {
        let path = self.model.lock().unwrap();
        let model = WhisperModel::at(&path).filter(|_| path.exists())?.name();
        Some(Hearing { model, card: false })
    }

    fn prepare(&self) -> Result<(), PortError> {
        let model = self.model.lock().unwrap().clone();
        self.prepare_with(&model)
    }

    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
    ) -> Result<Heard, PortError> {
        let path = self.model.lock().unwrap().clone();
        let decode = |audio: &[f32], language: &str| {
            self.with_model(&path, |loaded| tokens(loaded, audio, language, prompt))
        };
        words::hear(&path, samples, language, decode)
    }
}

/// Each token of the text, its bytes and its probability.
type Tokens = Vec<(Vec<u8>, f32)>;

fn tokens(
    Loaded { state, end, .. }: &mut Loaded,
    audio: &[f32],
    language: &str,
    prompt: Option<&str>,
) -> Result<Tokens, PortError> {
    let mut params = params(language, audio.len(), WORDS_THREADS);
    if let Some(prompt) = prompt {
        params.set_initial_prompt(prompt);
    }
    state.full(params, audio).map_err(failed)?;
    let mut tokens = Tokens::new();
    for segment in state.as_iter() {
        for token in (0..segment.n_tokens()).filter_map(|at| segment.get_token(at)) {
            if token.token_id() < *end {
                let bytes = token.to_bytes().map_err(failed)?;
                tokens.push((bytes.to_vec(), token.token_probability()));
            }
        }
    }
    Ok(tokens)
}

/// A tag Whisper doesn't know (studyAid's server sends its own) would decode as nonsense: it detects instead. One with a
/// NUL would panic inside whisper-rs, which aborts the app.
fn language_known(language: &str) -> bool {
    !language.contains('\0') && whisper_rs::get_lang_id(language).is_some()
}

/// What Whisper gets of a phrase: its speech, and silence up to the least it takes.
fn phrase(samples: &[f32]) -> Vec<f32> {
    let mut audio = trim_silence(samples).to_vec();
    if audio.len() < MIN_SAMPLES {
        audio.resize(MIN_SAMPLES, 0.0);
    }
    audio
}

fn run(state: &mut WhisperState, audio: &[f32], language: &str) -> Result<String, PortError> {
    state
        .full(params(language, audio.len(), PHRASE_THREADS), audio)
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
    let (_, probabilities) = state
        .lang_detect(0, threads(PHRASE_THREADS))
        .map_err(failed)?;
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
fn params(language: &str, samples: usize, most_threads: usize) -> FullParams<'_, '_> {
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(Some(language));
    // The encoder sees 30 s by default; a phrase needs only its own length (one position per
    // 20 ms) plus a margin, which makes it several times faster. medium and large-v3-turbo loop on
    // the phrase until the token cap with a margin of 64; 512 keeps them correct (Spanish test set:
    // turbo WER 332% → 14%) and is still ~1.7x faster than the full window.
    params.set_audio_ctx(window(samples) as i32);
    // Speech is ~3 tokens a second; the cap stops a decoder stuck repeating itself.
    params.set_max_tokens((samples / 16_000 * 6 + 16) as i32);
    params.set_n_threads(threads(most_threads) as i32);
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

fn threads(most: usize) -> usize {
    thread::available_parallelism().map_or(4, |n| n.get().min(most))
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
