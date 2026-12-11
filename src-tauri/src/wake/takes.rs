//! Settings › Voice › Hey Nexus › Train my voice (RF-55): one take at a time from the default microphone. A word take
//! stops by itself after a pause once speech was heard, or at its limit; a room take records its whole length.
//! The take waits in memory until the person keeps it.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use serde::Serialize;

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource};
use crate::ports::wake::Label;

const RATE: usize = 16_000;
/// A word take's limit when the UI gives none.
pub const WORD_SECONDS: f32 = 2.5;
/// Quiet after speech that ends a word take.
const PAUSE: usize = RATE * 7 / 10;
/// A read counts as speech over this RMS, or over 4 times the quietest read so far if that is louder.
const SPEECH_RMS: f64 = 300.0;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TakeResult {
    /// Speech was heard (always true for a room take).
    pub heard: bool,
    /// Loudest sample, in dBFS.
    pub peak_db: f32,
}

#[derive(Default)]
pub struct Takes {
    /// The recording's stop switch, while one runs.
    running: Mutex<Option<Arc<AtomicBool>>>,
    pending: Mutex<Option<(Label, Vec<i16>)>>,
}

impl Takes {
    pub fn is_recording(&self) -> bool {
        self.running
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .is_some()
    }

    /// Records a take and keeps it pending; `level` gets each read's level in dBFS.
    pub fn record(
        &self,
        capture: &dyn AudioCapture,
        label: Label,
        max_seconds: f32,
        level: &dyn Fn(f32),
    ) -> Result<TakeResult, PortError> {
        let stop = Arc::new(AtomicBool::new(false));
        {
            let mut running = self.running.lock().unwrap_or_else(PoisonError::into_inner);
            if running.is_some() {
                return Err(PortError::Failed("a take is already recording".into()));
            }
            *running = Some(stop.clone());
        }
        let result = record(capture, label, max_seconds, &stop, level);
        *self.running.lock().unwrap_or_else(PoisonError::into_inner) = None;
        let (samples, heard) = result?;
        let peak = samples.iter().map(|s| s.unsigned_abs()).max().unwrap_or(0);
        let peak_db = 20.0 * (f32::from(peak.max(1)) / 32_768.0).log10();
        *self.pending.lock().unwrap_or_else(PoisonError::into_inner) =
            heard.then_some((label, samples));
        Ok(TakeResult { heard, peak_db })
    }

    /// The take to keep, if one is waiting.
    pub fn take_pending(&self) -> Option<(Label, Vec<i16>)> {
        self.pending
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take()
    }

    /// Stops a recording early and drops what is waiting.
    pub fn cancel(&self) {
        if let Some(stop) = self
            .running
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .as_ref()
        {
            stop.store(true, Ordering::Relaxed);
        }
        self.take_pending();
    }
}

fn record(
    capture: &dyn AudioCapture,
    label: Label,
    max_seconds: f32,
    stop: &AtomicBool,
    level: &dyn Fn(f32),
) -> Result<(Vec<i16>, bool), PortError> {
    let mut stream = capture.open(AudioSource::Microphone(None))?;
    let limit = (max_seconds.max(0.5) * RATE as f32) as usize;
    let (mut samples, mut heard, mut quiet, mut floor) = (Vec::new(), false, 0, f64::MAX);
    while samples.len() < limit && !stop.load(Ordering::Relaxed) {
        let read = stream.read()?;
        if read.is_empty() {
            continue;
        }
        let rms =
            (read.iter().map(|&s| f64::from(s).powi(2)).sum::<f64>() / read.len() as f64).sqrt();
        level((20.0 * (rms.max(1.0) / 32_768.0).log10()) as f32);
        floor = floor.min(rms.max(1.0));
        if rms >= SPEECH_RMS.max(4.0 * floor) {
            heard = true;
            quiet = 0;
        } else {
            quiet += read.len();
        }
        samples.extend(read);
        if label != Label::Room && heard && quiet >= PAUSE {
            break;
        }
    }
    samples.truncate(limit);
    Ok((samples, heard || label == Label::Room))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ports::audio::AudioStream;

    /// 0.5 s of quiet, 0.5 s loud, then quiet for ever: 50 ms per read.
    struct Word(usize);

    impl AudioStream for Word {
        fn sample_rate(&self) -> u32 {
            16_000
        }
        fn read(&mut self) -> Result<Vec<i16>, PortError> {
            self.0 += 1;
            let loud = (11..=20).contains(&self.0);
            Ok(vec![if loud { 3_000 } else { 20 }; 800])
        }
    }

    struct Mic;

    impl AudioCapture for Mic {
        fn open(&self, _: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
            Ok(Box::new(Word(0)))
        }
    }

    #[test]
    fn a_word_take_stops_at_the_pause_and_waits_to_be_kept() {
        let takes = Takes::default();
        let result = takes
            .record(&Mic, Label::Pos, WORD_SECONDS, &|_| {})
            .unwrap();
        assert!(result.heard);
        let (label, samples) = takes.take_pending().unwrap();
        assert_eq!(label, Label::Pos);
        // 1 s of word and before, then the 0.7 s pause: well under the 2.5 s limit.
        assert_eq!(samples.len(), 800 * 34);
        assert!(!takes.is_recording());
    }
}
