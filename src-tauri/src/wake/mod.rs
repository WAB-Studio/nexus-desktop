//! "Hey Nexus" (RF-44): while switched on in Settings, the default microphone is listened to on this PC only;
//! hearing the wake word opens the bar and starts a dictation that ends by itself. Nothing is recorded or sent
//! before that, and the log keeps only how many detections there were and their score.

pub mod detector;

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager};

use self::detector::{OnnxDetector, WakeDetector};
use crate::adapters::windows::audio_capture::WasapiCapture;
use crate::modules::meetings::runtime::MeetingsState;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream};
use crate::settings::SettingsState;
use crate::{bar, dictation};

/// Event to the bar with each detection, `{ score }`, for its "heard you" pulse.
pub const HEARD: &str = "wake-word-heard";
/// Where the bundle puts the models (`tauri.conf.json` › `bundle.resources`).
const MODELS: &str = "resources/wake";
/// How often the listener asks whether a meeting or a dictation has the microphone.
const BUSY_CHECK: Duration = Duration::from_secs(1);
/// After the microphone fails to open or read.
const RETRY: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Wake {
    /// The running listener's switch; `None` while off.
    running: Mutex<Option<Arc<AtomicBool>>>,
    heard: AtomicU32,
}

#[derive(Clone, Serialize)]
struct Heard {
    score: f32,
}

pub fn setup(app: &App) {
    app.manage(Wake::default());
    if app.state::<SettingsState>().get().wake_word {
        set_enabled(app.handle(), true);
    }
}

/// Starts or stops the listener (Settings' switch).
pub fn set_enabled(app: &AppHandle, enabled: bool) {
    let wake = app.state::<Wake>();
    let mut running = wake.running.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(old) = running.take() {
        old.store(false, Ordering::Relaxed);
    }
    if !enabled {
        return;
    }
    let dir = match app.path().resource_dir() {
        Ok(dir) => dir.join(MODELS),
        Err(e) => {
            log::warn!("wake word off: no resource folder: {e}");
            return;
        }
    };
    let flag = Arc::new(AtomicBool::new(true));
    *running = Some(flag.clone());
    let app = app.clone();
    thread::spawn(move || {
        let mut detector = match OnnxDetector::load(&dir) {
            Ok(detector) => detector,
            Err(e) => {
                log::warn!("wake word off: models not loaded: {e}");
                return;
            }
        };
        listen(
            &WasapiCapture,
            &mut detector,
            &flag,
            &|| busy(&app),
            &|score| heard(&app, score),
        );
    });
}

/// Reads the default microphone until `running` is cleared, handing each detection to `heard`. The microphone
/// is closed while `busy()`: another part of Nexus records with it.
fn listen(
    capture: &dyn AudioCapture,
    detector: &mut dyn WakeDetector,
    running: &AtomicBool,
    busy: &dyn Fn() -> bool,
    heard: &dyn Fn(f32),
) {
    let mut stream: Option<Box<dyn AudioStream>> = None;
    let mut checked: Option<Instant> = None;
    let mut failing = false;
    while running.load(Ordering::Relaxed) {
        if checked.is_none_or(|at| at.elapsed() >= BUSY_CHECK) {
            checked = Some(Instant::now());
            if busy() {
                stream = None;
                thread::sleep(BUSY_CHECK);
                continue;
            }
        }
        let Some(open) = stream.as_mut() else {
            match capture.open(AudioSource::Microphone(None)) {
                Ok(opened) => {
                    detector.reset();
                    stream = Some(opened);
                    failing = false;
                }
                Err(e) => mic_failed(&mut failing, &e.to_string()),
            }
            continue;
        };
        match open.read() {
            Ok(samples) => {
                if let Some(score) = detector.push(&samples) {
                    heard(score);
                    // The dictation it starts takes the microphone: check now, not in a second.
                    checked = None;
                }
            }
            Err(e) => {
                stream = None;
                mic_failed(&mut failing, &e.to_string());
            }
        }
    }
}

/// Logged once per run of failures, not every retry.
fn mic_failed(failing: &mut bool, error: &str) {
    if !*failing {
        log::warn!("wake word: microphone: {error}");
    }
    *failing = true;
    thread::sleep(RETRY);
}

/// A meeting being recorded or a dictation under way has the microphone.
fn busy(app: &AppHandle) -> bool {
    let meeting = app.try_state::<MeetingsState>().is_some_and(|meetings| {
        !meetings
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .recording()
            .is_empty()
    });
    meeting || !dictation::is_idle(app)
}

/// The bar opens listening, as the shortcut plus Ctrl+Space would, and shows that it heard.
fn heard(app: &AppHandle, score: f32) {
    let count = app.state::<Wake>().heard.fetch_add(1, Ordering::Relaxed) + 1;
    log::info!("wake word heard #{count} score={score:.2}");
    bar::show(app);
    dictation::start_hands_free(app);
    if let Err(e) = app.emit_to(bar::LABEL, HEARD, Heard { score }) {
        log::warn!("wake word not told to the bar: {e}");
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;
    use crate::ports::PortError;

    struct Silence;

    impl AudioStream for Silence {
        fn sample_rate(&self) -> u32 {
            16_000
        }
        fn read(&mut self) -> Result<Vec<i16>, PortError> {
            Ok(vec![0; 800])
        }
    }

    struct Mic;

    impl AudioCapture for Mic {
        fn open(&self, _: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
            Ok(Box::new(Silence))
        }
    }

    /// Hears the wake word on the third read.
    struct Fake(u32);

    impl WakeDetector for Fake {
        fn push(&mut self, _: &[i16]) -> Option<f32> {
            self.0 += 1;
            (self.0 == 3).then_some(0.9)
        }
        fn reset(&mut self) {
            self.0 = 0;
        }
    }

    #[test]
    fn a_detection_opens_the_bar() {
        let running = AtomicBool::new(true);
        let opened = Cell::new(None);
        listen(&Mic, &mut Fake(0), &running, &|| false, &|score| {
            opened.set(Some(score));
            running.store(false, Ordering::Relaxed);
        });
        assert_eq!(opened.get(), Some(0.9));
    }
}
