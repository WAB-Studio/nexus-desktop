//! The microphone during a dictation (held Ctrl+Space, or hands-free after "Hey Nexus"), on its own thread: audio
//! objects can't leave it. What it records so far is shared, so the bar's dictation can transcribe it while the
//! person speaks.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Instant;

use super::endpoint::{End, Endpoint};
use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource};

/// Ten minutes at 16 kHz. A key stuck down or a page that never calls stop would otherwise grow memory without
/// end (RNF-02); past it the rest is dropped.
const MAX_SAMPLES: usize = 16_000 * 600;

/// Called once a hands-free recording ended by itself, with whether there is something to hand on (speech, or the
/// microphone's error); from another thread than the recording's, so it may `stop` the recorder.
pub type OnEnd = Box<dyn FnOnce(bool) + Send>;

/// What a recording holds so far.
#[derive(Default)]
pub struct Audio {
    samples: Mutex<Vec<i16>>,
    /// Where the last speech ended, in samples.
    speech_end: AtomicUsize,
}

impl Audio {
    /// How many samples so far.
    pub fn recorded(&self) -> usize {
        self.samples.lock().unwrap().len()
    }

    /// Samples `from..to`, as Whisper takes them: mono 16 kHz floats in [-1, 1].
    pub fn between(&self, from: usize, to: usize) -> Vec<f32> {
        let samples = self.samples.lock().unwrap();
        let to = to.min(samples.len());
        samples[from.min(to)..to]
            .iter()
            .map(|&s| to_float(s))
            .collect()
    }

    pub fn speech_end(&self) -> usize {
        self.speech_end.load(Ordering::Relaxed)
    }
}

pub struct Recorder {
    stop: Arc<AtomicBool>,
    audio: Arc<Audio>,
    thread: JoinHandle<Result<(), PortError>>,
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
        let audio = Arc::new(Audio::default());
        let (stopped, recording) = (stop.clone(), audio.clone());
        let thread = thread::spawn(move || {
            let recorded = capture_until(&*capture, &stopped, &recording, &mut on_end);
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
        Self {
            stop,
            audio,
            thread,
        }
    }

    /// The recording so far, while it goes on.
    pub fn audio(&self) -> Arc<Audio> {
        self.audio.clone()
    }

    /// What was recorded, as Whisper takes it: mono 16 kHz floats in [-1, 1].
    pub fn stop(self) -> Result<Vec<f32>, PortError> {
        self.stop.store(true, Ordering::Relaxed);
        self.thread
            .join()
            .map_err(|_| PortError::Failed("recording thread panicked".into()))??;
        Ok(self.audio.between(0, usize::MAX))
    }
}

fn to_float(sample: i16) -> f32 {
    f32::from(sample) / 32_768.0
}

fn capture_until(
    capture: &dyn AudioCapture,
    stopped: &AtomicBool,
    audio: &Audio,
    on_end: &mut Option<OnEnd>,
) -> Result<(), PortError> {
    let mut stream = capture.open(AudioSource::Microphone(None))?;
    let mut endpoint = Endpoint::default();
    let started = Instant::now();
    while !stopped.load(Ordering::Relaxed) {
        let read = stream.read()?;
        let end = endpoint.push(&read);
        audio
            .speech_end
            .store(endpoint.speech_end(), Ordering::Relaxed);
        {
            let mut samples = audio.samples.lock().unwrap();
            let room = MAX_SAMPLES - samples.len();
            samples.extend(read.into_iter().take(room));
        }
        if let Some(end) = end
            && let Some(on_end) = on_end.take()
        {
            log::info!(
                "dictation: end of speech ({end:?}) after {} ms, the last speech {} ms before",
                started.elapsed().as_millis(),
                (endpoint.total() - endpoint.speech_end()) / 16,
            );
            let speech = end != End::NoSpeech;
            thread::spawn(move || on_end(speech));
            stopped.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}
