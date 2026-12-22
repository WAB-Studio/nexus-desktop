//! "Hey Nexus" (RF-56): while switched on in Settings, the default microphone is listened to on this PC only;
//! hearing the wake word opens the bar and starts a dictation that ends by itself. Nothing is recorded or sent
//! before that, and the log keeps only how many detections there were and their score. RF-55: with "Learn my
//! voice" on, a detection the person keeps or cancels becomes one of their examples, and a verifier trained on
//! them must agree too. Each detection is also checked in the shadow by the local Whisper (`shadow`).

pub mod detector;
pub mod personal;
pub mod shadow;
pub mod takes;
pub mod verifier;

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager};

use self::detector::{OnnxDetector, WakeDetector};
use self::personal::{ModelFeaturizer, Personal};
use self::takes::Takes;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::windows::audio_capture::WasapiCapture;
use crate::modules::meetings::runtime::MeetingsState;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream};
use crate::ports::wake::{Label, Source};
use crate::settings::{self, SettingsState};
use crate::{bar, dictation};

/// Event to the bar with each detection, `{ score }`, for its "heard you" pulse.
pub const HEARD: &str = "wake-word-heard";
/// Where the bundle puts the models (`tauri.conf.json` › `bundle.resources`).
const MODELS: &str = "resources/wake";
/// How often the listener asks whether a meeting or a dictation has the microphone.
const BUSY_CHECK: Duration = Duration::from_secs(1);
/// After the microphone fails to open or read.
const RETRY: Duration = Duration::from_secs(5);
/// A detection cancelled this soon was a false one (RF-55)...
const CANCEL_WINDOW: Duration = Duration::from_secs(2);
/// ...and one whose dictation ends in text this soon was right.
const KEEP_WINDOW: Duration = Duration::from_secs(15);
/// A dictation's end this long after a detection is still that detection's outcome, for the shadow check.
const SHADOW_WINDOW: Duration = Duration::from_secs(60);

pub struct Wake {
    /// The running listener's switch; `None` while off.
    running: Mutex<Option<Arc<AtomicBool>>>,
    heard: AtomicU32,
    /// The last detection's 2 s, until its dictation says whether it was right.
    last_hit: Mutex<Option<(Instant, Vec<i16>)>>,
    /// The last detection's shadow id, until its dictation ends.
    last_shadow: Mutex<Option<(u64, Instant)>>,
    /// The detection whose Whisper check hasn't answered yet: its bar is still hidden.
    confirming: Mutex<Option<u64>>,
    pub personal: Arc<Personal>,
    pub takes: Takes,
}

#[derive(Clone, Serialize)]
struct Heard {
    score: f32,
}

pub fn setup(app: &App) -> tauri::Result<()> {
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    let featurizer = Arc::new(ModelFeaturizer::new(
        app.path().resource_dir()?.join(MODELS),
    ));
    app.manage(Wake {
        running: Mutex::new(None),
        heard: AtomicU32::new(0),
        last_hit: Mutex::new(None),
        last_shadow: Mutex::new(None),
        confirming: Mutex::new(None),
        personal: Arc::new(Personal::new(store, featurizer)),
        takes: Takes::default(),
    });
    if app.state::<SettingsState>().get().wake_word {
        set_enabled(app.handle(), true);
    }
    Ok(())
}

/// Starts or stops the listener (Settings' switch).
pub fn set_enabled(app: &AppHandle, enabled: bool) {
    let wake = app.state::<Wake>();
    let mut running = wake.running.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(old) = running.take() {
        old.store(false, Ordering::Relaxed);
    }
    // RF-64: the microphone isn't listened to before the privacy policy is accepted.
    if !enabled || !settings::consented(app) {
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
    let verifier = wake.personal.verifier.clone();
    let app = app.clone();
    thread::spawn(move || {
        let mut detector = match OnnxDetector::load(&dir) {
            Ok(detector) => detector.with_verifier(verifier),
            Err(e) => {
                log::warn!("wake word off: models not loaded: {e:#}");
                return;
            }
        };
        listen(
            &WasapiCapture,
            &mut detector,
            &flag,
            &|| busy(&app),
            &|score, clip| heard(&app, score, clip),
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
    heard: &dyn Fn(f32, Vec<i16>),
) {
    let mut stream: Option<Box<dyn AudioStream>> = None;
    let mut checked: Option<Instant> = None;
    let mut failing = false;
    let mut paused = false;
    while running.load(Ordering::Relaxed) {
        if checked.is_none_or(|at| at.elapsed() >= BUSY_CHECK) {
            checked = Some(Instant::now());
            if busy() != paused {
                paused = !paused;
                log::info!(
                    "wake word {}",
                    if paused {
                        "paused: the microphone is in use"
                    } else {
                        "resumed"
                    }
                );
            }
            if paused {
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
                // Whoever took the microphone since the last check is talking to someone else.
                if let Some(score) = detector.push(&samples)
                    && !busy()
                {
                    heard(score, detector.clip());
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

/// A meeting being recorded, a dictation recording or a training take has the microphone.
fn busy(app: &AppHandle) -> bool {
    let meeting = app.try_state::<MeetingsState>().is_some_and(|meetings| {
        !meetings
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .recording()
            .is_empty()
    });
    meeting || dictation::is_recording(app) || app.state::<Wake>().takes.is_recording()
}

/// The dictation starts listening at once, as the shortcut plus Ctrl+Space would, and the bar is told so it clears
/// the last request; it shows only once Whisper confirms the detection (RF-56), so a false one never shows.
fn heard(app: &AppHandle, score: f32, clip: Vec<i16>) {
    let wake = app.state::<Wake>();
    let count = wake.heard.fetch_add(1, Ordering::Relaxed) + 1;
    log::info!("wake word heard #{count} score={score:.2}");
    let learn = app
        .state::<SettingsState>()
        .get()
        .wake_learn
        .unwrap_or(true);
    *wake.last_hit.lock().unwrap_or_else(PoisonError::into_inner) =
        (learn && !clip.is_empty()).then(|| (Instant::now(), clip.clone()));
    if let Err(e) = app.emit_to(bar::LABEL, HEARD, Heard { score }) {
        log::warn!("wake word not told to the bar: {e}");
    }
    if clip.is_empty() {
        dictation::start_hands_free(app);
        bar::show(app);
        return;
    }
    let id = shadow::id();
    *wake
        .last_shadow
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = Some((id, Instant::now()));
    *wake
        .confirming
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = Some(id);
    dictation::start_hands_free(app);
    shadow::check(app, id, score, clip, move |app, open| {
        // Only if the bar still follows this detection: a newer one may own it by now.
        let wake = app.state::<Wake>();
        let mut confirming = wake
            .confirming
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if *confirming != Some(id) {
            return;
        }
        *confirming = None;
        drop(confirming);
        match open {
            true => bar::show(app),
            false => dictation::cancel(app),
        }
    });
}

/// A detection's Whisper check hasn't answered: its hands-free dictation doesn't end yet, so no text reaches a hidden
/// bar.
pub fn confirming(app: &AppHandle) -> bool {
    app.try_state::<Wake>().is_some_and(|wake| {
        wake.confirming
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .is_some()
    })
}

/// The dictation a detection started ended in text: the detection was right (RF-55).
pub fn confirmed(app: &AppHandle) {
    shadow_outcome(app, "text");
    learn(app, Label::Pos, KEEP_WINDOW);
}

/// The person cancelled the dictation: a detection just before it was a false one (RF-55).
pub fn cancelled(app: &AppHandle) {
    shadow_outcome(app, "cancelled");
    learn(app, Label::Neg, CANCEL_WINDOW);
}

fn shadow_outcome(app: &AppHandle, outcome: &str) {
    let Some(wake) = app.try_state::<Wake>() else {
        return;
    };
    let last = wake
        .last_shadow
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take();
    if let Some((id, at)) = last.filter(|(_, at)| at.elapsed() <= SHADOW_WINDOW) {
        shadow::outcome(app, id, outcome, at.elapsed().as_millis() as u64);
    }
}

fn learn(app: &AppHandle, label: Label, within: Duration) {
    let Some(wake) = app.try_state::<Wake>() else {
        return;
    };
    let hit = wake
        .last_hit
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take();
    let Some((at, clip)) = hit else {
        return;
    };
    if at.elapsed() > within {
        return;
    }
    // Off the caller's thread (the UI's, or the end of a dictation): the store may be busy, e.g. with a backup.
    let personal = wake.personal.clone();
    thread::spawn(move || {
        if let Err(e) = personal.add(label, Source::Use, &clip) {
            log::warn!("wake example not kept: {e}");
        }
    });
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
        listen(&Mic, &mut Fake(0), &running, &|| false, &|score, _| {
            opened.set(Some(score));
            running.store(false, Ordering::Relaxed);
        });
        assert_eq!(opened.get(), Some(0.9));
    }

    /// The release merges its two files over `tauri.conf.json` as JSON merge patches: a list of resources there was
    /// replaced by the sidecar's map, and 0.1.18 shipped without the models.
    #[test]
    fn the_release_bundles_the_models_where_setup_looks() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let mut base = serde_json::Map::new();
        for name in [
            "tauri.conf.json",
            "tauri.sidecar.json",
            "tauri.release.json",
        ] {
            let file = std::fs::read_to_string(dir.join(name)).unwrap();
            let file: serde_json::Value = serde_json::from_str(&file).unwrap();
            let resources = file["bundle"]["resources"].as_object();
            base.extend(
                resources
                    .expect("a map, or the merge drops the others")
                    .clone(),
            );
        }
        let (glob, target) = base
            .iter()
            .find(|(_, target)| target.as_str() == Some(&format!("{MODELS}/")))
            .expect("the wake models are bundled into MODELS");
        let source = dir.join(glob.trim_end_matches("*.onnx"));
        for file in [
            "melspectrogram.onnx",
            "embedding_model.onnx",
            "hey_nexus.onnx",
        ] {
            assert!(source.join(file).is_file(), "{file} missing for {target}");
        }
        assert!(base.contains_key("../sidecar/claude/dist/sidecar.mjs"));
        let library = "onnxruntime.dll";
        assert_eq!(base["binaries/voice/onnxruntime.dll"], library);
    }
}
