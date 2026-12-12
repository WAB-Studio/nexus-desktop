//! The bar's dictation in real time (RF-06): while the person speaks, `small` on the CPU transcribes the words not
//! yet committed about once a second and the bar shows them. A phrase is re-transcribed whole until it passes
//! `COMMIT_AFTER`; then the words before its quietest moment are committed and later passes cover only the rest, so a
//! pass never grows past ~10 s of audio. When the recording ends, the last pass usually covered every word already
//! and is the final text; otherwise one more pass over the uncommitted rest finishes it.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use super::recorder::Audio;
use crate::adapters::whisper::WhisperStt;
use crate::ports::PortError;

/// A pass starts at most once a second...
const REFRESH: Duration = Duration::from_secs(1);
/// ...and leaves the CPU this long between passes when one takes longer than that.
const REST: Duration = Duration::from_millis(250);
/// Half a second of new audio before a pass is worth it.
const MIN_PASS: usize = 8_000;
/// Past this the uncommitted audio is cut at its quietest moment...
const COMMIT_AFTER: usize = 16_000 * 10;
/// ...at least this far from either end, so a cut never takes a word still being said.
const CUT_MARGIN: usize = 16_000 * 2;
/// The quietest moment is the quietest 300 ms.
const CUT_WINDOW: usize = 4_800;
/// The first pass over this much audio settles the language for the rest of the dictation.
const SETTLE_LANGUAGE: usize = 16_000 * 2;

pub type OnText = Box<dyn Fn(String) + Send>;

pub struct Live {
    stop: Arc<AtomicBool>,
    audio: Arc<Audio>,
    stt: Arc<WhisperStt>,
    model: PathBuf,
    thread: JoinHandle<Transcript>,
}

/// What the passes so far heard.
#[derive(Default)]
struct Transcript {
    committed: String,
    /// Where the uncommitted audio starts.
    start: usize,
    language: Option<String>,
    /// The last pass over the uncommitted audio: up to which sample, and its text.
    last: Option<(usize, String)>,
    passes: u32,
    pass_ms: u128,
}

impl Live {
    /// Transcribes `audio` while it grows; `on_text` gets the whole text so far after each pass.
    pub fn start(stt: Arc<WhisperStt>, model: PathBuf, audio: Arc<Audio>, on_text: OnText) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let (stopped, recording, engine, file) =
            (stop.clone(), audio.clone(), stt.clone(), model.clone());
        let thread = thread::spawn(move || {
            let mut transcript = Transcript::default();
            while !stopped.load(Ordering::SeqCst) {
                let began = Instant::now();
                let len = recording.recorded();
                let speech = recording.speech_end() > transcript.start;
                if speech && len - transcript.start >= MIN_PASS {
                    if let Err(e) = transcript.pass(&engine, &file, &recording, len) {
                        log::warn!("dictation: a live pass failed: {e}");
                        break;
                    }
                    // A pass that ended after the session did shows nothing: the bar moved on.
                    if !stopped.load(Ordering::SeqCst) {
                        on_text(transcript.text(None));
                    }
                }
                let next = (began + REFRESH).max(Instant::now() + REST);
                while !stopped.load(Ordering::SeqCst) && Instant::now() < next {
                    thread::sleep(Duration::from_millis(50));
                }
            }
            transcript
        });
        Self {
            stop,
            audio,
            stt,
            model,
            thread,
        }
    }

    /// Stops the passes without waiting for one under way: Esc, ×, or no speech.
    pub fn cancel(self) {
        self.stop.store(true, Ordering::SeqCst);
    }

    /// The final text of `samples`, the whole recording: the last pass when it reached the last speech, else one more
    /// pass over what is not committed.
    pub fn finish(self, samples: &[f32]) -> Result<String, PortError> {
        self.stop.store(true, Ordering::SeqCst);
        let started = Instant::now();
        let mut transcript = self
            .thread
            .join()
            .map_err(|_| PortError::Failed("the live transcription panicked".into()))?;
        let speech_end = self.audio.speech_end();
        let reused = matches!(&transcript.last, Some((covered, _)) if *covered >= speech_end);
        let text = match reused {
            true => transcript.text(None),
            false if samples.len() > transcript.start => {
                let rest =
                    transcript.transcribe(&self.stt, &self.model, &samples[transcript.start..])?;
                transcript.text(Some(rest))
            }
            false => transcript.text(Some(String::new())),
        };
        log::info!(
            "dictation: final text {} ms after the end ({} live passes, {} ms each on average, {})",
            started.elapsed().as_millis(),
            transcript.passes,
            transcript.pass_ms / u128::from(transcript.passes.max(1)),
            if reused {
                "the last pass reused"
            } else {
                "one more pass"
            },
        );
        Ok(text)
    }
}

impl Transcript {
    /// The committed words and `tail`, or the last pass's when it is `None`.
    fn text(&self, tail: Option<String>) -> String {
        let tail = tail.or_else(|| self.last.as_ref().map(|(_, text)| text.clone()));
        [self.committed.as_str(), tail.as_deref().unwrap_or_default()]
            .join(" ")
            .trim()
            .to_string()
    }

    /// One pass over the uncommitted audio up to `len`; past `COMMIT_AFTER`, commits the words before its quietest
    /// moment instead.
    fn pass(
        &mut self,
        stt: &WhisperStt,
        model: &Path,
        audio: &Audio,
        len: usize,
    ) -> Result<(), PortError> {
        let tail = audio.between(self.start, len);
        if tail.len() > COMMIT_AFTER {
            let cut = quietest(&tail[CUT_MARGIN..tail.len() - CUT_MARGIN]) + CUT_MARGIN;
            let words = self.transcribe(stt, model, &tail[..cut])?;
            self.committed = [self.committed.as_str(), words.as_str()]
                .join(" ")
                .trim()
                .to_string();
            self.start += cut;
            self.last = None;
            return Ok(());
        }
        let text = self.transcribe(stt, model, &tail)?;
        self.last = Some((len, text));
        Ok(())
    }

    fn transcribe(
        &mut self,
        stt: &WhisperStt,
        model: &Path,
        samples: &[f32],
    ) -> Result<String, PortError> {
        let started = Instant::now();
        let languages: Vec<&str> = match &self.language {
            Some(language) => vec![language.as_str()],
            None => super::LANGUAGES.to_vec(),
        };
        let (text, language) = stt.transcribe_with(model, samples, &languages)?;
        if self.language.is_none() && samples.len() >= SETTLE_LANGUAGE {
            self.language = Some(language);
        }
        self.passes += 1;
        self.pass_ms += started.elapsed().as_millis();
        Ok(text)
    }
}

/// Where the quietest `CUT_WINDOW` of `samples` starts.
fn quietest(samples: &[f32]) -> usize {
    samples
        .chunks(CUT_WINDOW)
        .map(|window| window.iter().map(|s| s * s).sum::<f32>() / window.len() as f32)
        .enumerate()
        .min_by(|(_, a), (_, b)| a.total_cmp(b))
        .map_or(0, |(i, _)| i * CUT_WINDOW)
}
