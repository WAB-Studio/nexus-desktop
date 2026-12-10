//! The microphone while Ctrl+Space is held, on its own thread: audio objects can't leave it.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource};

pub struct Recorder {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<Result<Vec<i16>, PortError>>,
}

impl Recorder {
    pub fn start(capture: Arc<dyn AudioCapture>) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = stop.clone();
        let thread = thread::spawn(move || {
            let mut stream = capture.open(AudioSource::Microphone(None))?;
            let mut samples = Vec::new();
            while !stopped.load(Ordering::Relaxed) {
                samples.extend(stream.read()?);
            }
            Ok(samples)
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
