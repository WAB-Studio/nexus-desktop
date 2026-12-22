//! Dictation (RF-06): with the bar open or Home's ask field focused, holding Ctrl+Space records the microphone and
//! streams it to Deepgram, which shows the words in that field as they are said (`cloud`; Whisper on this PC
//! without a key or when Deepgram fails); on release it takes the text as if it had been typed (RF-02). After
//! "Hey Nexus" (RF-56) the same recording starts hands-free in the bar and ends with the phrase (`hands_free`).
//! A session (recording or transcribing) outlives a blur: only Esc or × ends it.

mod cloud;
mod endpoint;
pub mod engine;
pub mod gpu;
mod hands_free;
mod models;
pub mod recorder;
mod session;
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
pub use self::models::{
    Local as LocalModel, ModelInfo, asks_for_model, cancel_download, download_model, local_model,
    models, set_model,
};
use self::recorder::Microphone;
pub use self::session::MIN_SAMPLES;
use self::session::{Local, Session};
use crate::adapters::download::{self, Running};
use crate::adapters::whisper::WhisperStt;
use crate::adapters::whisper::model::{DEFAULT_MODEL, MODELS, WhisperModel};
use crate::bar;
use crate::ports::audio::AudioCapture;
use crate::settings::SettingsState;
use crate::testing::hearing::Ears;

/// Event with each `Update`, for the window that dictates (a download's, for every window that doesn't).
pub const DICTATION_CHANGED: &str = "dictation-changed";
/// Without Deepgram the bar dictates with `small` on the CPU, when it is here, whatever Settings chose: measured on this
/// PC it is faster than `large-v3-turbo`.
const BAR_MODEL: WhisperModel = WhisperModel::Small;
/// The bar never stays on "Transcribing…": past this it shows an error, whatever the model is doing.
const TRANSCRIBE_LIMIT: Duration = Duration::from_secs(30);

/// What the bar shows, as `{ state, ... }`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
enum Update {
    Idle,
    /// Ctrl+Space with no Deepgram key and no model on this PC: the bar asks before downloading it (`download_model`).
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
    /// An answer is being recorded in studyAid.
    #[error("the microphone is in use")]
    MicrophoneInUse,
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
    Recording(Session),
    /// With its session: a result that comes back after the bar moved on is dropped.
    Transcribing(u64),
}

pub struct Dictation {
    phase: Mutex<Phase>,
    /// The last session's id.
    sessions: AtomicU64,
    /// The window whose field has the focus (Ctrl+Space dictates into it), and the one the session dictates into.
    field: Mutex<Option<&'static str>>,
    owner: Mutex<&'static str>,
    /// The CPU model chosen in Settings (studyAid's dictation), and the last chosen one that was on this PC: a
    /// cancelled download of a new choice goes back to it.
    model: Mutex<WhisperModel>,
    installed: Mutex<Option<WhisperModel>>,
    models_dir: PathBuf,
    /// A model's download: it holds nothing else back.
    model_download: Running,
    microphone: Microphone,
    cpu: Arc<WhisperStt>,
    engine: Arc<Engine>,
    /// RF-58: the GPU pack's folder, whether it is on, the model it runs on this GPU (when ready), the GPU's name
    /// from its server's log, and its download.
    pack_dir: PathBuf,
    gpu_enabled: AtomicBool,
    gpu_model: Mutex<Option<WhisperModel>>,
    gpu_name: Arc<Mutex<Option<String>>>,
    gpu_download: Running,
}

impl Dictation {
    /// The first of these on this PC, or any that is; with none, the chosen one, which is the one to download.
    fn here(&self, first: &[WhisperModel]) -> WhisperModel {
        let mut models = first.iter().chain(&MODELS);
        let here = models.find(|model| model.path(&self.models_dir).exists());
        here.copied().unwrap_or(*self.model.lock().unwrap())
    }

    /// The bar's, and the wake word's check.
    fn bar_model(&self) -> WhisperModel {
        let chosen = *self.model.lock().unwrap();
        self.here(&[BAR_MODEL, chosen])
    }

    /// studyAid's, and what stands by for the GPU.
    fn cpu_model(&self) -> WhisperModel {
        let chosen = *self.model.lock().unwrap();
        self.here(&[chosen])
    }

    /// Whatever changed it: the choice in Settings, or a file that came.
    fn settle_model(&self) {
        self.cpu.set_model(self.cpu_model().path(&self.models_dir));
    }

    /// The model studyAid's next dictation uses.
    fn current_model(&self) -> WhisperModel {
        match *self.gpu_model.lock().unwrap() {
            Some(model) if self.engine.on_gpu() => model,
            _ => self.cpu_model(),
        }
    }
}

/// What the bar's local model hears in `samples` (mono, 16 kHz, in [-1, 1]): the wake word's shadow check (RF-56).
pub fn transcribe_clip(
    app: &AppHandle,
    samples: &[f32],
    languages: &[&str],
) -> Result<String, String> {
    let dictation = app.state::<Dictation>();
    let model = dictation.bar_model().path(&dictation.models_dir);
    if !model.exists() {
        return Err("the bar's local model isn't on this PC".into());
    }
    dictation
        .cpu
        .transcribe_with(&model, samples, languages)
        .map(|(text, _)| text)
        .map_err(|e| e.to_string())
}

/// `capture`: the system's microphone (RNF-15).
pub fn setup(app: &App, capture: Arc<dyn AudioCapture>) -> tauri::Result<()> {
    let app_data = app.path().app_data_dir()?;
    let models_dir = app_data.join("whisper");
    let pack_dir = crate::adapters::whisper::pack::dir(&app_data);
    // What a download cut by closing the app left: never loaded, only taking space.
    download::discard_parts(&models_dir);
    crate::adapters::whisper::pack::discard_parts(&pack_dir);
    let cpu = Arc::new(WhisperStt::new(DEFAULT_MODEL.path(&models_dir)));
    let engine = Arc::new(Engine::new(cpu.clone()));
    let microphone = Microphone::new(capture);
    // studyAid listens with the same engine and model (RF-35).
    let ears = Ears {
        app: app.handle().clone(),
        real: engine.clone(),
    };
    crate::modules::studyaid::voice::setup(app, Arc::new(ears), microphone.clone())?;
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
        model_download: Running::default(),
        microphone,
        pack_dir,
        gpu_enabled: AtomicBool::new(false),
        gpu_model: Mutex::default(),
        gpu_name: Arc::default(),
        gpu_download: Running::default(),
    });
    let saved = app.state::<SettingsState>().get();
    if let Some(model) = saved
        .whisper_model
        .as_deref()
        .and_then(WhisperModel::from_name)
    {
        set_model(app.handle(), model);
    }
    app.state::<Dictation>().settle_model();
    gpu::set_enabled(app.handle(), saved.whisper_gpu);
    models::resume_download(app.handle());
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

/// A dictation or an answer in studyAid has the microphone: the wake word pauses. A transcription doesn't hold it, so "Hey Nexus" can start
/// the next dictation while one is still being transcribed.
pub fn is_recording(app: &AppHandle) -> bool {
    app.try_state::<Dictation>()
        .is_some_and(|dictation| dictation.microphone.taken())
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
        Phase::Recording(_) => return,
    }
    // "Hey Nexus" always dictates into the bar.
    let field = *dictation.field.lock().unwrap();
    *dictation.owner.lock().unwrap() = match hands_free {
        true => bar::LABEL,
        false => field.unwrap_or(bar::LABEL),
    };
    let id = dictation.sessions.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(session) = Session::open(app, id, hands_free) else {
        return;
    };
    *phase = Phase::Recording(session);
    send(app, Update::Recording);
}

/// Session `id` is still the one recording or being transcribed: its words may show.
fn current(app: &AppHandle, id: u64) -> bool {
    match &*app.state::<Dictation>().phase.lock().unwrap() {
        Phase::Recording(session) => session.id == id,
        Phase::Transcribing(session) => *session == id,
        Phase::Idle => false,
    }
}

/// A hands-free recording is over: session `id`, if it still records, is handed on (`keep`) or cancelled.
fn end(app: &AppHandle, id: u64, keep: bool) {
    match keep {
        true => release_if(app, Some(id)),
        false => cancel_if(app, Some(id)),
    }
}

/// Ctrl+Space released.
fn release(app: &AppHandle) {
    release_if(app, None);
}

fn release_if(app: &AppHandle, id: Option<u64>) {
    let dictation = app.state::<Dictation>();
    let recording = {
        let mut phase = dictation.phase.lock().unwrap();
        match mem::replace(&mut *phase, Phase::Idle) {
            Phase::Recording(recording) if id.is_none_or(|id| id == recording.id) => {
                *phase = Phase::Transcribing(recording.id);
                recording
            }
            other => {
                *phase = other;
                return;
            }
        }
    };
    let session = recording.id;
    let recorded = recording.started.elapsed();
    log::info!(
        "dictation: transcribing after {} ms of recording",
        recorded.as_millis()
    );
    send(app, Update::Transcribing);
    let local = Local::of(&dictation);
    let app = app.clone();
    let (done, result) = mpsc::channel();
    thread::spawn(move || {
        let _ = done.send(recording.finish(local));
    });
    thread::spawn(move || {
        let ended = Instant::now();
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
        log::info!(
            "dictation: text {} ms after the end, {} ms in all",
            ended.elapsed().as_millis(),
            (recorded + ended.elapsed()).as_millis()
        );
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

/// Esc or × (the bar's `cancel_dictation`), the bar losing the focus outside a session, or a hands-free recording
/// that heard no speech: the session ends, its recording or the late text of its transcription dropped, and a
/// finished notice is cleared; a download carries on. Never waits for the microphone.
pub fn cancel(app: &AppHandle) {
    cancel_if(app, None);
}

/// `cancel`, only while session `id` records when given.
fn cancel_if(app: &AppHandle, id: Option<u64>) {
    let dictation = app.state::<Dictation>();
    let ended = {
        let mut phase = dictation.phase.lock().unwrap();
        let ours = match &*phase {
            Phase::Recording(session) => id.is_none_or(|id| id == session.id),
            Phase::Idle | Phase::Transcribing(_) => id.is_none(),
        };
        if !ours {
            return;
        }
        mem::replace(&mut *phase, Phase::Idle)
    };
    match ended {
        Phase::Recording(session) => {
            log::info!("dictation: cancelled while recording");
            session.cancel();
            crate::wake::cancelled(app);
        }
        Phase::Transcribing(_) => log::info!("dictation: cancelled while transcribing"),
        Phase::Idle => {}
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
    if let Err(e) = app.emit_to(owner, DICTATION_CHANGED, update) {
        log::warn!("dictation update not sent: {e}");
    }
}
