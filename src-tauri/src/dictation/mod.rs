//! Dictation (RF-06): with the bar open, holding Ctrl+Space records the microphone; on release
//! Whisper transcribes it on this PC and the bar takes the text as if it had been typed (RF-02). After
//! "Hey Nexus" (RF-56) the same recording starts hands-free and ends at a pause.

pub mod engine;
pub mod gpu;
pub mod recorder;

use std::mem;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use self::engine::Engine;
use self::recorder::Recorder;
use crate::adapters::whisper::WhisperStt;
use crate::adapters::whisper::model::{self, DEFAULT_MODEL, WhisperModel};
use crate::bar;
use crate::ports::PortError;
use crate::ports::audio::AudioCapture;
use crate::ports::speech::SpeechToText;
use crate::settings::SettingsState;

pub const SHORTCUT: &str = "Ctrl+Space";
/// Event with each `Update`, for the bar.
pub const DICTATION_CHANGED: &str = "dictation-changed";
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
    },
    Downloading {
        percent: u8,
    },
    /// The model just arrived: Ctrl+Space works from now on.
    Ready,
    /// The person stopped the download: nothing of it is left.
    Cancelled,
    Recording,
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

enum Phase {
    Idle,
    /// With its cancel switch.
    Downloading(Arc<AtomicBool>),
    Recording(Recorder),
    /// With its session: a result that comes back after the bar moved on is dropped.
    Transcribing(u64),
}

pub struct Dictation {
    phase: Mutex<Phase>,
    /// The last transcription's session.
    sessions: AtomicU64,
    /// The CPU model chosen in Settings, and the last chosen one that was on this PC: a cancelled download of a
    /// new choice goes back to it.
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

    /// The model the next dictation needs on this PC.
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
            listen(&handle, *focused);
        }
    });
    Ok(())
}

/// Settings (RF-40): the next dictation uses `model`, downloading it if needed.
pub fn set_model(app: &AppHandle, model: WhisperModel) {
    let dictation = app.state::<Dictation>();
    let previous = mem::replace(&mut *dictation.model.lock().unwrap(), model);
    if previous.path(&dictation.models_dir).exists() {
        *dictation.installed.lock().unwrap() = Some(previous);
    }
    dictation
        .cpu
        .set_model(dictation.cpu_model().path(&dictation.models_dir));
}

/// Ctrl+Space belongs to other apps too (editors, input methods): it is taken only while the
/// bar has the focus, which is also while it is visible.
fn listen(app: &AppHandle, focused: bool) {
    let shortcut: Shortcut = SHORTCUT.parse().expect("valid accelerator");
    let shortcuts = app.global_shortcut();
    let result = if focused && !shortcuts.is_registered(shortcut) {
        shortcuts.on_shortcut(shortcut, on_shortcut)
    } else if !focused && shortcuts.is_registered(shortcut) {
        // Off the UI thread: stopping a recording waits for the microphone, and the bar can't hide meanwhile.
        let app = app.clone();
        thread::spawn(move || cancel(&app));
        shortcuts.unregister(shortcut)
    } else {
        Ok(())
    };
    if let Err(e) = result {
        log::warn!("dictation shortcut: {e}");
    }
}

fn on_shortcut(app: &AppHandle, _: &Shortcut, event: ShortcutEvent) {
    match event.state {
        ShortcutState::Pressed => press(app),
        ShortcutState::Released => release(app),
    }
}

fn press(app: &AppHandle) {
    start(app, false);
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
    let model = dictation.current_model();
    if !model.path(&dictation.models_dir).exists() {
        send(
            app,
            Update::Missing {
                size_mb: model.size_mb(),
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
    *phase = Phase::Recording(recorder);
    log::info!(
        "dictation: recording ({})",
        if hands_free { "hands-free" } else { "held" }
    );
    let stt = dictation.engine.clone();
    thread::spawn(move || {
        if let Err(e) = stt.prepare() {
            log::warn!("whisper model not loaded: {e}");
        }
    });
    send(app, Update::Recording);
}

fn release(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let session = dictation.sessions.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(recorder) = take_recorder(
        &mut dictation.phase.lock().unwrap(),
        Phase::Transcribing(session),
    ) else {
        return;
    };
    let model = dictation.current_model().name();
    log::info!("dictation: transcribing with {model}");
    send(app, Update::Transcribing);
    let (app, stt) = (app.clone(), dictation.engine.clone());
    let (done, result) = mpsc::channel();
    thread::spawn(move || {
        let started = Instant::now();
        let result = transcribe(recorder, &*stt);
        let seconds = started.elapsed().as_secs_f64();
        log::info!("dictation: {seconds:.1} s to transcribe with {model}");
        let _ = done.send(result);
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
    });
}

fn transcribe(recorder: Recorder, stt: &dyn SpeechToText) -> Result<String, DictationError> {
    let samples = recorder
        .stop()
        .map_err(|e| DictationError::Microphone(e.to_string()))?;
    if samples.len() < MIN_SAMPLES {
        return Ok(String::new());
    }
    stt.transcribe(&samples, LANGUAGES)
        .map_err(|e| DictationError::Transcription(e.to_string()))
}

/// The bar lost the focus (Esc and a click outside hide it), or a hands-free recording heard no speech: the session
/// ends, its recording or the late text of its transcription dropped, and a finished notice is cleared; a download
/// carries on.
fn cancel(app: &AppHandle) {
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
        Phase::Recording(recorder) => {
            log::info!("dictation: cancelled while recording");
            let _ = recorder.stop();
            crate::wake::cancelled(app);
        }
        Phase::Transcribing(_) => log::info!("dictation: cancelled while transcribing"),
        Phase::Idle | Phase::Downloading(_) => {}
    }
    send(app, Update::Idle);
}

/// Leaves `next` in place of a recording and returns its recorder; any other phase stays.
fn take_recorder(phase: &mut Phase, next: Phase) -> Option<Recorder> {
    match mem::replace(phase, next) {
        Phase::Recording(recorder) => Some(recorder),
        other => {
            *phase = other;
            None
        }
    }
}

/// The bar's "Yes" to downloading the model (RF-06): never without it.
pub fn download_model(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let mut phase = dictation.phase.lock().unwrap();
    let model = dictation.current_model();
    if !matches!(*phase, Phase::Idle) || model.path(&dictation.models_dir).exists() {
        return;
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *phase = Phase::Downloading(cancel.clone());
    download(app, model, dictation.models_dir.clone(), cancel);
}

/// Stops the model download, if one runs; it ends as `Cancelled`.
pub fn cancel_download(app: &AppHandle) {
    if let Phase::Downloading(cancel) = &*app.state::<Dictation>().phase.lock().unwrap() {
        cancel.store(true, Ordering::SeqCst);
    }
}

/// After a cancelled download, a chosen model that isn't on this PC gives way to the last chosen one that is (or
/// any that is), in Settings too.
fn back_to_installed(app: &AppHandle) {
    let dictation = app.state::<Dictation>();
    let dir = &dictation.models_dir;
    if dictation.model.lock().unwrap().path(dir).exists() {
        return;
    }
    let remembered = *dictation.installed.lock().unwrap();
    let Some(model) = remembered.filter(|m| m.path(dir).exists()).or_else(|| {
        model::MODELS
            .iter()
            .filter_map(|name| WhisperModel::from_name(name))
            .find(|m| m.path(dir).exists())
    }) else {
        return;
    };
    set_model(app, model);
    if let Err(e) = app
        .state::<SettingsState>()
        .update(|s| s.whisper_model = Some(model.name().into()))
    {
        log::warn!("whisper model not saved: {e}");
    }
}

/// Settings' list (RF-40): each model with its size, whether it is already on this PC and whether it is slow there.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    name: &'static str,
    size_mb: u64,
    downloaded: bool,
    slow: bool,
}

pub fn models(app: &AppHandle) -> Vec<ModelInfo> {
    let dir = &app.state::<Dictation>().models_dir;
    model::MODELS
        .iter()
        .filter_map(|name| WhisperModel::from_name(name))
        .map(|m| ModelInfo {
            name: m.name(),
            size_mb: m.size_mb(),
            downloaded: m.path(dir).exists(),
            slow: m.slow(),
        })
        .collect()
}

fn download(app: &AppHandle, model: WhisperModel, dir: PathBuf, cancel: Arc<AtomicBool>) {
    let app = app.clone();
    thread::spawn(move || {
        let progress = |percent| send(&app, Update::Downloading { percent });
        let result =
            tauri::async_runtime::block_on(model::download(model, &dir, progress, &cancel));
        *app.state::<Dictation>().phase.lock().unwrap() = Phase::Idle;
        send(
            &app,
            match result {
                Ok(_) => Update::Ready,
                Err(_) if cancel.load(Ordering::SeqCst) => {
                    back_to_installed(&app);
                    Update::Cancelled
                }
                Err(PortError::Unavailable(e)) => Update::Failed {
                    error: DictationError::Download(e),
                },
                Err(e) => Update::Failed {
                    error: DictationError::DownloadFailed(e.to_string()),
                },
            },
        );
    });
}

fn send(app: &AppHandle, update: Update) {
    // The cause only: errors carry the device's or Whisper's message, never the transcript (RNF-11).
    if let Update::Failed { error } = &update {
        log::warn!("dictation failed: {error}");
    }
    if let Err(e) = app.emit(DICTATION_CHANGED, update) {
        log::warn!("dictation update not sent: {e}");
    }
}
