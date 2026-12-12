//! The microphone during a dictation (held Ctrl+Space, or hands-free after "Hey Nexus"), on its own thread: audio
//! objects can't leave it. A tap sees each read as it comes (the bar streams it to Deepgram); the whole recording is
//! kept too, for the local fallback.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource};

/// Ten minutes at 16 kHz. A key stuck down or a page that never calls stop would otherwise grow memory without
/// end (RNF-02); past it the rest is dropped.
const MAX_SAMPLES: usize = 16_000 * 600;

/// Gets each read of the microphone, on the recording's thread. Dropped when the recording ends, a failure included.
pub type Tap = Box<dyn FnMut(&[i16]) + Send>;

pub struct Recorder {
    stop: Arc<AtomicBool>,
    samples: Arc<Mutex<Vec<i16>>>,
    thread: JoinHandle<Result<(), PortError>>,
}

impl Recorder {
    pub fn start(capture: Arc<dyn AudioCapture>) -> Self {
        Self::tapped(capture, Box::new(|_| {}))
    }

    pub fn tapped(capture: Arc<dyn AudioCapture>, mut tap: Tap) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let samples = Arc::new(Mutex::new(Vec::new()));
        let (stopped, recording) = (stop.clone(), samples.clone());
        let thread = thread::spawn(move || {
            let mut stream = capture.open(AudioSource::Microphone(None))?;
            while !stopped.load(Ordering::Relaxed) {
                let read = stream.read()?;
                tap(&read[..]);
                let mut samples = recording.lock().unwrap();
                let room = MAX_SAMPLES - samples.len();
                samples.extend(read.into_iter().take(room));
            }
            Ok(())
        });
        Self {
            stop,
            samples,
            thread,
        }
    }

    /// What was recorded, as Whisper takes it: mono 16 kHz floats in [-1, 1].
    pub fn stop(self) -> Result<Vec<f32>, PortError> {
        self.stop.store(true, Ordering::Relaxed);
        self.thread
            .join()
            .map_err(|_| PortError::Failed("recording thread panicked".into()))??;
        let samples = self.samples.lock().unwrap();
        Ok(samples.iter().map(|&s| f32::from(s) / 32_768.0).collect())
    }
}
