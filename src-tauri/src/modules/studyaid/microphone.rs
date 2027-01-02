//! The microphone for studyAid's page (RF-35): its samples as they come, and nothing else. What is said, where it goes and
//! that none of it is lost are the page's (`ui/studyaid/voice/recording.ts`), which does the same in a browser.

use std::sync::{Mutex, mpsc};
use std::thread;

use serde::Serialize;

pub use crate::dictation::recorder::Microphone;
use crate::dictation::recorder::Recorder;
use crate::ports::PortError;

/// Reaches the page as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum MicrophoneError {
    #[error("microphone: {0}")]
    Microphone(String),
    /// Windows' privacy settings keep it from Nexus.
    #[error("microphone denied")]
    MicrophoneDenied,
    /// The bar or Home is dictating.
    #[error("the microphone is in use")]
    MicrophoneInUse,
}

impl From<PortError> for MicrophoneError {
    fn from(error: PortError) -> Self {
        match error.to_string() {
            // E_ACCESSDENIED.
            why if why.contains("0x80070005") => Self::MicrophoneDenied,
            why => Self::Microphone(why),
        }
    }
}

/// Who gets the samples, 16 bits at 16 kHz: nothing in them is the end, its own or the microphone's.
type Take = Box<dyn Fn(Vec<u8>) + Send>;

struct Taker(Take);

impl Drop for Taker {
    fn drop(&mut self) {
        (self.0)(Vec::new());
    }
}

pub struct Open {
    microphone: Microphone,
    recorder: Mutex<Option<Recorder>>,
}

impl Open {
    /// `microphone` is shared with the bar's.
    pub fn new(microphone: Microphone) -> Self {
        Self {
            microphone,
            recorder: Mutex::default(),
        }
    }

    /// Answers once it gives sound. Blocking.
    pub fn open(&self, take: Take) -> Result<(), MicrophoneError> {
        let (opened, first) = mpsc::channel();
        let taker = Taker(take);
        let tap = Box::new(move |read: &[i16]| {
            // Only the first one is waited for.
            let _ = opened.send(());
            (taker.0)(
                read.iter()
                    .flat_map(|sample| sample.to_le_bytes())
                    .collect(),
            );
        });
        let recorder = self.microphone.record(0, tap);
        let recorder = recorder.ok_or(MicrophoneError::MicrophoneInUse)?;
        *self.recorder.lock().unwrap() = Some(recorder);
        // With no lock held: Windows may take its time to open it, and the page may go meanwhile.
        if first.recv().is_err()
            && let Some(recorder) = self.recorder.lock().unwrap().take()
        {
            // Its end says why there was no sound.
            recorder.stop()?;
        }
        Ok(())
    }

    /// What it still had is given first, and then its end. Nobody waits for the microphone.
    pub fn close(&self) {
        let recorder = self.recorder.lock().unwrap().take();
        if let Some(recorder) = recorder {
            thread::spawn(move || recorder.stop());
        }
    }
}
