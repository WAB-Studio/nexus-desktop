//! Dictation (RF-06): with the bar open or Home's ask field focused, holding Ctrl+Space records the microphone, and
//! Whisper `small` on this PC shows the words in that field as they are said (`live`); on release it takes the text
//! as if it had been typed (RF-02). After "Hey Nexus" (RF-56) the same recording starts hands-free in the bar and
//! ends at a pause. A session (recording or transcribing) outlives a blur: only Esc or × ends it.

pub mod endpoint;
pub mod engine;
pub mod gpu;
pub mod live;
mod models;
pub mod recorder;
mod shortcut;

use std::mem;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager, WindowEvent};

use self::engine::Engine;
use self::live::Live;
pub use self::models::{ModelInfo, cancel_download, download_model, models, set_model};
use self::recorder::Recorder;
use crate::adapters::whisper::WhisperStt;
use crate::adapters::whisper::model::{self, DEFAULT_MODEL, WhisperModel};
use crate::bar;
use crate::ports::audio::AudioCapture;
use crate::settings::SettingsState;

/// Event with each `Update`, for the window that dictates (a download's progress, for every window).
pub const DICTATION_CHANGED: &str = "dictation-changed";
/// The bar dictates with `small` on the CPU whatever Settings chose: measured on this PC it is faster than
/// `large-v3-turbo`, and fast enough to show the words while they are said.
const BAR_MODEL: WhisperModel = WhisperModel::Small;
/// Dictation is in Spanish or English whatever the UI language (SPEC).
const LANGUAGES: &[&str] = &["es", "en"];
/// Less than 0.3 s at 16 kHz is a tap, not speech.
const MIN_SAMPLES: usize = 4_800;
/// The bar never stays on "Transcribing…": past this it shows an error, whatever the model is doing.
const TRANSCRIBE_LIMIT: Duration = Duration::from_secs(30);

/// What the bar shows, as `{ state, ... }`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
enum Update {
    Idle,
    /// Ctrl+Space with no model on this PC: the bar asks before downloading it (`download_model`).
    Missing {
        size_mb: u64,
        model: &'static str,
    },
    Downloading {
        percent: u8,
    },
    /// The model just arrived: Ctrl+Space works from now on.
    Ready,
    /// The person stopped the download: nothing of it is left.
    Cancelled,
    Recording,
    /// The words heard so far, while recording or transcribing; the state stays as it was.
    Partial {
        text: String,
    },
    Transcribing,
    Text {
        text: String,
    },
    Failed {
        error: DictationError,
    },
}

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
enum DictationError {
    #[error("microphone: {0}")]
    Microphone(String),
    /// A network error: the person checks the connection.
    #[error("model download: {0}")]
    Download(String),
    /// Anything else (an HTTP status, a corrupt file, the disk): the detail is only in the log.
    #[error("model download failed: {0}")]
    DownloadFailed(String),
    #[error("transcription: {0}")]
    Transcription(String),
}

/// A recording under way, with its live transcription.
struct Session {
    recorder: Recorder,
    live: Live,
    hands_free: bool,
    started: Instant,
    /// The focus was already taken back once.
    refocused: bool,
}

enum Phase {
    Idle,
    /// With its cancel switch.
    Downloading(Arc<AtomicBool>),
    Recording(Session),
    /// With its session: a result that comes back after the bar moved on is dropped.
    Transcribing(u64),
}

pub struct Dictation {
    phase: Mutex<Phase>,
    /// The last transcription's session.
    sessions: AtomicU64,
    /// The window whose field has the focus (Ctrl+Space dictates into it), and the one the session dictates into.
    field: Mutex<Option<&'static str>>,
    owner: Mutex<&'static str>,
    /// The CPU model chosen in Settings (studyAid's dictation), and the last chosen one that was on this PC: a
    /// cancelled download of a new choice goes back to it.
    model: Mutex<WhisperModel>,
    installed: Mutex<Option<WhisperModel>>,
    models_dir: PathBuf,
    capture: Arc<dyn AudioCapture>,
    cpu: Arc<WhisperStt>,
    engine: Arc<Engine>,
    /// RF-58: the GPU pack's folder, whether it is on, the model it runs on this GPU (when ready), the GPU's name
    /// from its server's log, and its download's cancel switch while one runs.
    pack_dir: PathBuf,
    gpu_enabled: AtomicBool,
    gpu_model: Mutex<Option<WhisperModel>>,
    gpu_name: Arc<Mutex<Option<String>>>,
    gpu_download: Mutex<Option<Arc<AtomicBool>>>,
}

impl Dictation {
    /// While the GPU pack is on, the CPU stands by with `small` (RF-58); otherwise it runs the chosen model.
    fn cpu_model(&self) -> WhisperModel {
        match self.gpu_enabled.load(Ordering::SeqCst) {
            true => WhisperModel::Small,
            false => *self.model.lock().unwrap(),
        }
    }

    /// The model studyAid's next dictation needs on this PC (the bar's is always `BAR_MODEL`).
    fn current_model(&self) -> WhisperModel {
        match *self.gpu_model.lock().unwrap() {
            Some(model) if self.engine.on_gpu() => model,
            _ => self.cpu_model(),
        }
    }
}

/// `capture`: the system's microphone (RNF-15).
pub fn setup(app: &App, capture: Arc<dyn AudioCapture>) -> tauri::Result<()> {
    let app_data = app.path().app_data_dir()?;
    let models_dir = app_data.join("whisper");
    let pack_dir = crate::adapters::whisper::pack::dir(&app_data);
    // What a download cut by closing the app left: never loaded, only taking space.
    model::discard_parts(&models_dir);
    crate::adapters::whisper::pack::discard_parts(&pack_dir);
    let cpu = Arc::new(WhisperStt::new(DEFAULT_MODEL.path(&models_dir)));
    let engine = Arc::new(Engine::new(cpu.clone()));
    // studyAid's page dictates with the same engine and model (RF-35).
    crate::modules::studyaid::voice::setup(app, engine.clone(), capture.clone());
    app.manage(Dictation {
        phase: Mutex::new(Phase::Idle),
        sessions: AtomicU64::new(0),
        field: Mutex::default(),
        owner: Mutex::new(bar::LABEL),
        model: Mutex::new(DEFAULT_MODEL),
        installed: Mutex::default(),
        cpu,
        engine,
        models_dir,
        capture,
        pack_dir,
        gpu_enabled: AtomicBool::new(false),
        gpu_model: Mutex::default(),
        gpu_name: Arc::default(),
        gpu_download: Mutex::default(),
    });
    let saved = app.state::<SettingsState>().get();
    if let Some(model) = saved
        .whisper_model
        .as_deref()
        .and_then(WhisperModel::from_name)
    {
        set_model(app.handle(), model);
    }
    gpu::set_enabled(app.handle(), saved.whisper_gpu);
    let handle = app.handle().clone();
    let bar = app
        .get_webview_window(bar::LABEL)
        .expect("bar::setup runs first");
    bar.on_window_event(move |event| {
        if let WindowEvent::Focused(focused) = event {
            shortcut::listen(&handle, bar::LABEL, *focused);
        }
    });
    Ok(())
}

/// Home's ask field (in window `label`) took or left the focus; leaving the window counts as leaving it.
pub fn field(app: &AppHandle, label: &'static str, focused: bool) {
    if app.try_state::<Dictation>().is_some() {
        shortcut::listen(app, label, focused);
    }
}

/// RF-56: "Hey Nexus" was heard. Records as Ctrl+Space does, but ends by itself after a pause; with no speech
/// at all the bar just goes back to idle.
pub fn start_hands_free(app: &AppHandle) {
    start(app, true);
}

/// A dictation has the microphone: the wake word pauses. A transcription doesn't hold it, so "Hey Nexus" can start
/// the next dictation while one is still being transcribed.
pub fn is_recording(app: &AppHandle) -> bool {
    app.try_state::<Dictation>()
        .is_some_and(|dictation| matches!(*dictation.phase.lock().unwrap(), Phase::Recording(_)))
}

fn start(app: &AppHandle, hands_free: bool) {
    let dictation = app.state::<Dictation>();
    let mut phase = dictation.phase.lock().unwrap();
    match *phase {
        Phase::Idle => {}
        // A slow or stuck transcription never holds the next dictation back: its late text is dropped.
        Phase::Transcribing(_) => {
            log::info!("dictation: a new one replaces the transcription under way")
        }
        Phase::Downloading(_) | Phase::Recording(_) => return,
    }
    // "Hey Nexus" always dictates into the bar.
    let field = *dictation.field.lock().unwrap();
    *dictation.owner.lock().unwrap() = match hands_free {
        true => bar::LABEL,
        false => field.unwrap_or(bar::LABEL),
    };
    let path = BAR_MODEL.path(&dictation.models_dir);
    if !path.exists() {
        send(
            app,
            Update::Missing {
                size_mb: BAR_MODEL.size_mb(),
                model: BAR_MODEL.name(),
            },
        );
        return;
    }
    let capture = dictation.capture.clone();
    let recorder = if hands_free {
        let handle = app.clone();
        Recorder::start_hands_free(
            capture,
            Box::new(move |speech| match speech {
                true => release(&handle),
                false => cancel(&handle),
            }),
        )
    } else {
        Recorder::start(capture)
    };
    let handle = app.clone();
    let live = Live::start(
        dictation.cpu.clone(),
        path.clone(),
        recorder.audio(),
        Box::new(move |text| send(&handle, Update::Partial { text })),
    );
    *phase = Phase::Recording(Session {
        recorder,
        live,
        hands_free,
        started: Instant::now(),
        refocused: false,
    });
    log::info!(
        "dictation: recording ({}) with {}",
        if hands_free { "hands-free" } else { "held" },
        BAR_MODEL.name()
    );
    let cpu = dictation.cpu.clone();
    thread::spawn(move || {
        if let Err(e) = cpu.prepare_with(&path) {
            log::warn!("whisper model not loaded: {e}");
        }
    });
    send(app, Update::Recording);
}

fn release(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let session = dictation.sessions.fetch_add(1, Ordering::SeqCst) + 1;
    let recording = {
        let mut phase = dictation.phase.lock().unwrap();
        match mem::replace(&mut *phase, Phase::Transcribing(session)) {
            Phase::Recording(recording) => recording,
            other => {
                *phase = other;
                return;
            }
        }
    };
    log::info!(
        "dictation: transcribing after {} ms of recording",
        recording.started.elapsed().as_millis()
    );
    send(app, Update::Transcribing);
    let app = app.clone();
    let (done, result) = mpsc::channel();
    thread::spawn(move || {
        let _ = done.send(finish(recording));
    });
    thread::spawn(move || {
        let update = match result.recv_timeout(TRANSCRIBE_LIMIT) {
            Ok(Ok(text)) if text.is_empty() => Update::Idle,
            Ok(Ok(text)) => Update::Text { text },
            Ok(Err(error)) => Update::Failed { error },
            // A late result is dropped: the bar has moved on.
            Err(RecvTimeoutError::Timeout) => Update::Failed {
                error: DictationError::Transcription(format!(
                    "no text after {} s",
                    TRANSCRIBE_LIMIT.as_secs()
                )),
            },
            Err(RecvTimeoutError::Disconnected) => Update::Failed {
                error: DictationError::Transcription("the transcription stopped".into()),
            },
        };
        {
            let dictation = app.state::<Dictation>();
            let mut phase = dictation.phase.lock().unwrap();
            if !matches!(*phase, Phase::Transcribing(current) if current == session) {
                log::info!("dictation: dropped a transcription the bar moved on from");
                return;
            }
            *phase = Phase::Idle;
        }
        if matches!(update, Update::Text { .. }) {
            crate::wake::confirmed(&app);
        }
        send(&app, update);
        shortcut::back_if_unfocused(&app);
    });
}

fn finish(session: Session) -> Result<String, DictationError> {
    let samples = match session.recorder.stop() {
        Ok(samples) => samples,
        Err(e) => {
            session.live.cancel();
            return Err(DictationError::Microphone(e.to_string()));
        }
    };
    if samples.len() < MIN_SAMPLES {
        session.live.cancel();
        return Ok(String::new());
    }
    session
        .live
        .finish(&samples)
        .map_err(|e| DictationError::Transcription(e.to_string()))
}

/// Esc or × (the bar's `cancel_dictation`), the bar losing the focus outside a session, or a hands-free recording
/// that heard no speech: the session ends, its recording or the late text of its transcription dropped, and a
/// finished notice is cleared; a download carries on. Never waits for the microphone.
pub fn cancel(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let ended = {
        let mut phase = dictation.phase.lock().unwrap();
        match mem::replace(&mut *phase, Phase::Idle) {
            Phase::Downloading(cancel) => {
                *phase = Phase::Downloading(cancel);
                return;
            }
            ended => ended,
        }
    };
    match ended {
        Phase::Recording(session) => {
            log::info!("dictation: cancelled while recording");
            session.live.cancel();
            // Its audio is not wanted; stopping it waits for the microphone's last read.
            thread::spawn(move || {
                let _ = session.recorder.stop();
            });
            crate::wake::cancelled(app);
        }
        Phase::Transcribing(_) => log::info!("dictation: cancelled while transcribing"),
        Phase::Idle | Phase::Downloading(_) => {}
    }
    send(app, Update::Idle);
    shortcut::back_if_unfocused(app);
}

/// `cancel`, asked by window `label`: only its own session ends.
pub fn cancel_from(app: &AppHandle, label: &str) {
    if *app.state::<Dictation>().owner.lock().unwrap() == label {
        cancel(app);
    }
}

fn send(app: &AppHandle, update: Update) {
    // The cause only: errors carry the device's or Whisper's message, never the transcript (RNF-11).
    if let Update::Failed { error } = &update {
        log::warn!("dictation failed: {error}");
    }
    let owner = *app.state::<Dictation>().owner.lock().unwrap();
    let sent = match update {
        Update::Downloading { .. } | Update::Ready | Update::Cancelled => {
            app.emit(DICTATION_CHANGED, update)
        }
        _ => app.emit_to(owner, DICTATION_CHANGED, update),
    };
    if let Err(e) = sent {
        log::warn!("dictation update not sent: {e}");
    }
}
