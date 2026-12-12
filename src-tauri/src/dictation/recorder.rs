//! The microphone during a dictation (held Ctrl+Space, or hands-free after "Hey Nexus"), on its own thread: audio
//! objects can't leave it.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource};

/// Ten minutes at 16 kHz. A key stuck down or a page that never calls stop would otherwise grow memory without
/// end (RNF-02); past it the rest is dropped.
const MAX_SAMPLES: usize = 16_000 * 600;

/// A hands-free recording (RF-56) ends after this much silence following speech...
const TRAILING_SILENCE: usize = 16_000;
/// ...or at this length...
const HANDS_FREE_MAX: usize = 16_000 * 8;
/// ...or here with no speech at all.
const NO_SPEECH: usize = 16_000 * 4;
/// A read's RMS from which it counts as speech (about -36 dBFS).
const SPEECH_RMS: f64 = 500.0;

/// Called once a hands-free recording ended by itself, with whether there is something to hand on (speech, or the
/// microphone's error); from another thread than the recording's, so it may `stop` the recorder.
pub type OnEnd = Box<dyn FnOnce(bool) + Send>;

pub struct Recorder {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<Result<Vec<i16>, PortError>>,
}

impl Recorder {
    pub fn start(capture: Arc<dyn AudioCapture>) -> Self {
        Self::record(capture, None)
    }

    /// Records until a pause after speech (or a time limit), then calls `on_end`.
    pub fn start_hands_free(capture: Arc<dyn AudioCapture>, on_end: OnEnd) -> Self {
        Self::record(capture, Some(on_end))
    }

    fn record(capture: Arc<dyn AudioCapture>, mut on_end: Option<OnEnd>) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = stop.clone();
        let thread = thread::spawn(move || {
            let recorded = capture_until(&*capture, &stopped, &mut on_end);
            // The microphone failed: a hands-free recording ends too, or nothing would ever stop it and the wake word
            // would stay paused. `stop` hands its error on.
            if recorded.is_err()
                && let Some(on_end) = on_end
            {
                log::warn!("dictation: the microphone failed, the hands-free recording ends");
                thread::spawn(move || on_end(true));
            }
            recorded
        });
        Self { stop, thread }
    }

    /// What was recorded, as Whisper takes it: mono 16 kHz floats in [-1, 1].
    pub fn stop(self) -> Result<Vec<f32>, PortError> {
        self.stop.store(true, Ordering::Relaxed);
        let samples = self
            .thread
            .join()
            .map_err(|_| PortError::Failed("recording thread panicked".into()))??;
        Ok(samples.iter().map(|&s| f32::from(s) / 32_768.0).collect())
    }
}

fn capture_until(
    capture: &dyn AudioCapture,
    stopped: &AtomicBool,
    on_end: &mut Option<OnEnd>,
) -> Result<Vec<i16>, PortError> {
    let mut stream = capture.open(AudioSource::Microphone(None))?;
    let mut samples = Vec::new();
    let mut endpoint = Endpoint::default();
    while !stopped.load(Ordering::Relaxed) {
        let read = stream.read()?;
        if on_end.is_some()
            && let Some(speech) = endpoint.ended(&read)
        {
            let on_end = on_end.take().expect("checked just above");
            thread::spawn(move || on_end(speech));
            stopped.store(true, Ordering::Relaxed);
        }
        let room = MAX_SAMPLES - samples.len();
        samples.extend(read.into_iter().take(room));
    }
    Ok(samples)
}

/// When a hands-free recording is over.
#[derive(Default)]
struct Endpoint {
    total: usize,
    silence: usize,
    speech: bool,
}

impl Endpoint {
    /// `Some(heard speech)` once the recording should end.
    fn ended(&mut self, read: &[i16]) -> Option<bool> {
        if read.is_empty() {
            return None;
        }
        let energy = read.iter().map(|&s| f64::from(s).powi(2)).sum::<f64>() / read.len() as f64;
        if energy.sqrt() >= SPEECH_RMS {
            self.speech = true;
            self.silence = 0;
        } else {
            self.silence += read.len();
        }
        self.total += read.len();
        let over = if self.speech {
            self.silence >= TRAILING_SILENCE || self.total >= HANDS_FREE_MAX
        } else {
            self.total >= NO_SPEECH
        };
        over.then_some(self.speech)
    }
}
