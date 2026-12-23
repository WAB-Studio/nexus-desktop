//! The microphone while someone talks to Nexus (a dictation with Ctrl+Space or after "Hey Nexus", an answer in
//! studyAid), on its own thread: audio objects can't leave it. A tap sees each read as it comes (the bar streams it to Deepgram); the whole recording is
//! kept too, for the local fallback.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource};

/// Of a recording.
pub const RATE: usize = 16_000;

/// Gets each read of the microphone, on the recording's thread. Dropped when the recording ends, a failure included.
pub type Tap = Box<dyn FnMut(&[i16]) + Send>;

/// The microphone, for one of them at a time.
#[derive(Clone)]
pub struct Microphone {
    capture: Arc<dyn AudioCapture>,
    taken: Arc<AtomicBool>,
}

impl Microphone {
    pub fn new(capture: Arc<dyn AudioCapture>) -> Self {
        Self {
            capture,
            taken: Arc::default(),
        }
    }

    pub fn taken(&self) -> bool {
        self.taken.load(Ordering::SeqCst)
    }

    /// Records until it is stopped, and keeps the first `most` seconds: a key stuck down or a page that never calls
    /// stop would otherwise grow memory without end (RNF-02). `None` while another recording has it.
    pub fn record(&self, most: usize, tap: Tap) -> Option<Recorder> {
        if self.taken.swap(true, Ordering::SeqCst) {
            return None;
        }
        let held = Held(self.taken.clone());
        Some(Recorder::start(
            self.capture.clone(),
            held,
            most * RATE,
            tap,
        ))
    }
}

/// Gives the microphone back.
struct Held(Arc<AtomicBool>);

impl Drop for Held {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub struct Recorder {
    held: Held,
    stop: Arc<AtomicBool>,
    samples: Arc<Mutex<Vec<i16>>>,
    thread: JoinHandle<Result<(), PortError>>,
}

impl Recorder {
    fn start(capture: Arc<dyn AudioCapture>, held: Held, most: usize, mut tap: Tap) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let samples = Arc::new(Mutex::new(Vec::new()));
        let (stopped, recording) = (stop.clone(), samples.clone());
        let thread = thread::spawn(move || {
            let mut stream = capture.open(AudioSource::Microphone(None))?;
            while !stopped.load(Ordering::Relaxed) {
                let read = stream.read()?;
                tap(&read[..]);
                let mut samples = recording.lock().unwrap();
                let room = most - samples.len();
                samples.extend(read.into_iter().take(room));
            }
            Ok(())
        });
        Self {
            held,
            stop,
            samples,
            thread,
        }
    }

    /// What was recorded, as Whisper takes it: mono 16 kHz floats in [-1, 1].
    pub fn stop(self) -> Result<Vec<f32>, PortError> {
        self.stop.store(true, Ordering::Relaxed);
        // The next one needn't wait for this one's last read.
        drop(self.held);
        self.thread
            .join()
            .map_err(|_| PortError::Failed("recording thread panicked".into()))??;
        let samples = self.samples.lock().unwrap();
        Ok(samples.iter().map(|&s| f32::from(s) / 32_768.0).collect())
    }
}
