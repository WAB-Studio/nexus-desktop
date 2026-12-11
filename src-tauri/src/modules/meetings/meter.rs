//! The Meetings view's level meters before recording: while the view is open, the chosen "others" and mic
//! are opened only to measure them (a recording measures what it writes itself). Nothing is written or sent anywhere (RF-27: recording still
//! starts only from a click).

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use uuid::Uuid;

use super::recorder::Channel;
use crate::ports::audio::{AudioCapture, AudioSource};

/// How soon a source that failed is opened again, and how often the default microphone is checked.
const RETRY: Duration = Duration::from_secs(1);
/// Below this a level reads as silence.
const FLOOR_DBFS: f32 = -100.0;

/// One block's level (about 30 ms), in dBFS: `peak` is the true sample peak (the loudest sample), so no
/// transient inside the block is missed.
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
            thread::spawn(move || measure(capture.as_ref(), &source, channel, &stop, &on_level));
        }
        self.stop = Some(stop);
    }

    pub fn stop(&mut self) {
        if let Some(stop) = self.stop.take() {
            stop.store(true, Ordering::Relaxed);
        }
    }
}

/// Measures `source` until `stop` or the view is gone. A source that won't open or stops answering (unplugged,
/// held in exclusive mode, no output device) reads as silence and is opened again every `RETRY`; on the default
/// microphone, a new default device is opened as soon as Windows names it.
fn measure(
    capture: &dyn AudioCapture,
    source: &AudioSource,
    channel: Channel,
    stop: &AtomicBool,
    on_level: &OnLevel,
) {
    let level = |(rms, peak): (f32, f32)| Level {
        meeting: None,
        channel: channel.name(),
        rms,
        peak,
    };
    let follows_default = *source == AudioSource::Microphone(None);
    while !stop.load(Ordering::Relaxed) {
        let default = follows_default
            .then(|| capture.default_device(true))
            .flatten();
        let mut moved = false;
        if let Ok(mut stream) = capture.open(source.clone()) {
            let mut checked = Instant::now();
            while !stop.load(Ordering::Relaxed) {
                let Ok(samples) = stream.read() else { break };
                if !on_level(level(levels(&samples))) {
                    return;
                }
                if follows_default && checked.elapsed() >= RETRY {
                    checked = Instant::now();
                    moved = capture.default_device(true) != default;
                    if moved {
                        break;
                    }
                }
            }
            if moved || stop.load(Ordering::Relaxed) {
                continue;
            }
        }
        if !on_level(level(levels(&[]))) {
            return;
        }
        thread::sleep(RETRY);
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
