//! The Meetings view's level meters before recording: while the view is open, the chosen "others" and mic
//! are opened only to measure them (a recording measures what it writes itself). Nothing is written or sent anywhere (RF-27: recording still
//! starts only from a click).

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use serde::Serialize;
use uuid::Uuid;

use super::recorder::Channel;
use crate::ports::audio::{AudioCapture, AudioSource};

/// Below this a level reads as silence.
const FLOOR_DBFS: f32 = -100.0;

/// One block's level (about 100 ms), in dBFS.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Level {
    /// The recording measured; `None` for the meters before recording.
    pub meeting: Option<Uuid>,
    pub channel: &'static str,
    pub rms: f32,
    pub peak: f32,
}

/// Gets every level; returning `false` ends the meter (the view is gone).
pub type OnLevel = Arc<dyn Fn(Level) -> bool + Send + Sync>;

#[derive(Default)]
pub struct Meter {
    stop: Option<Arc<AtomicBool>>,
}

impl Meter {
    /// Measures `others` and `mic`, either of them maybe none, replacing what it measured.
    pub fn start(
        &mut self,
        capture: &Arc<dyn AudioCapture>,
        others: Option<AudioSource>,
        mic: Option<AudioSource>,
        on_level: OnLevel,
    ) {
        self.stop();
        let stop = Arc::new(AtomicBool::new(false));
        let sources = [(others, Channel::App), (mic, Channel::Mic)]
            .into_iter()
            .filter_map(|(source, channel)| Some((source?, channel)));
        for (source, channel) in sources {
            let (capture, stop, on_level) = (capture.clone(), stop.clone(), on_level.clone());
            thread::spawn(move || {
                let Ok(mut stream) = capture.open(source) else {
                    return;
                };
                while !stop.load(Ordering::Relaxed) {
                    let Ok(samples) = stream.read() else {
                        return;
                    };
                    let (rms, peak) = levels(&samples);
                    let level = Level {
                        meeting: None,
                        channel: channel.name(),
                        rms,
                        peak,
                    };
                    if !on_level(level) {
                        return;
                    }
                }
            });
        }
        self.stop = Some(stop);
    }

    pub fn stop(&mut self) {
        if let Some(stop) = self.stop.take() {
            stop.store(true, Ordering::Relaxed);
        }
    }
}

/// RMS and peak in dBFS of 16-bit samples; silence (or nothing) is `FLOOR_DBFS`.
pub fn levels(samples: &[i16]) -> (f32, f32) {
    if samples.is_empty() {
        return (FLOOR_DBFS, FLOOR_DBFS);
    }
    let full = f32::from(i16::MAX);
    let square: f64 = samples.iter().map(|&s| f64::from(s).powi(2)).sum();
    let rms = (square / samples.len() as f64).sqrt() as f32 / full;
    let peak = samples.iter().map(|s| s.unsigned_abs()).max().unwrap_or(0);
    let db = |x: f32| (20.0 * x.log10()).max(FLOOR_DBFS);
    (db(rms), db(f32::from(peak) / full))
}
