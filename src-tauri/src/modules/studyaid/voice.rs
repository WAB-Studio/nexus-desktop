//! studyAid's voice, all of it on this PC (RF-35): what the student says (`listening.rs`) and, here, what the server says
//! to say, as a sound the page plays through the media scheme.

use std::fs;
use std::sync::Arc;

use reqwest::RequestBuilder;
use reqwest::header::ACCEPT;
use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager};

use super::listening::{Listening, Microphone};
use crate::adapters::piper::voices::{Standing, Voice as PiperVoice};
use crate::adapters::piper::{Piper, Recipe, SpeakError};
use crate::adapters::studyaid::{ApiRequest, Backend, Reply, StudyAidError};
use crate::main_window::LABEL;
use crate::ports::PortError;
use crate::ports::speech::Listener;

/// To the window, a `Standing`, when it changes.
const VOICES: &str = "studyaid-voices";
/// A recipe's type (`SPOKEN_TYPE`, `app/shared/speech.ts`).
pub const RECIPE: &str = "application/vnd.studyaid.spoken+json";
/// This PC's own sounds, in the media scheme.
const SPOKEN: &str = "/voice/spoken/";
/// ONNX Runtime's library, beside `nexus.exe` (`tauri.release.json`), where Windows looks for what it needs too.
const LIBRARY: &str = "onnxruntime.dll";

/// Reaches the page as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum VoiceError {
    #[error("not recording")]
    NotRecording,
    /// Too short to be anything said.
    #[error("nothing recorded")]
    NothingRecorded,
    #[error("microphone: {0}")]
    Microphone(String),
    /// Windows' privacy settings keep it from Nexus.
    #[error("microphone denied")]
    MicrophoneDenied,
    /// The bar or Home is dictating.
    #[error("the microphone is in use")]
    MicrophoneInUse,
    /// No Whisper model on this PC: Settings › Voice has them.
    #[error("no speech model")]
    NoModel,
    #[error("the speech model is being downloaded")]
    ModelDownloading,
    #[error("transcription: {0}")]
    Transcription(String),
    /// Windows' own voice says it meanwhile.
    #[error("a voice is not on this PC yet")]
    VoiceMissing,
    #[error("voice: {0}")]
    Voice(String),
    #[serde(untagged)]
    #[error(transparent)]
    Server(#[from] StudyAidError),
}

impl VoiceError {
    pub(super) fn microphone(error: PortError) -> Self {
        match error.to_string() {
            // E_ACCESSDENIED.
            why if why.contains("0x80070005") => Self::MicrophoneDenied,
            why => Self::Microphone(why),
        }
    }
}

impl From<SpeakError> for VoiceError {
    fn from(error: SpeakError) -> Self {
        match error {
            SpeakError::NotHere => Self::VoiceMissing,
            SpeakError::Failed(e) => Self::Voice(e.to_string()),
        }
    }
}

/// A sound ready to play.
#[derive(Debug, Clone, Serialize)]
pub struct Said {
    /// For the media scheme.
    pub path: String,
    /// How long it is, which is what shadowing compares with.
    pub seconds: f64,
}

pub struct Voice {
    pub listening: Listening,
    piper: Piper,
}

/// `stt` and `microphone`: as in `Listening::new`.
pub fn setup(app: &App, stt: Arc<dyn Listener>, microphone: Microphone) -> tauri::Result<()> {
    let library = app.path().resource_dir()?.join(LIBRARY);
    let dir = app.path().app_data_dir()?.join(super::ID);
    let listening = Listening::new(stt, microphone);
    app.manage(Voice::new(listening, Piper::new(library, &dir)));
    Ok(())
}

impl Voice {
    pub fn new(listening: Listening, piper: Piper) -> Self {
        Self { listening, piper }
    }

    /// The recipe's sound, as FLAC. Blocking.
    pub fn speak(&self, recipe: &Recipe) -> Result<Vec<u8>, SpeakError> {
        let file = self.piper.speak(recipe)?.file;
        fs::read(file).map_err(|e| PortError::Failed(format!("studyAid's voice: {e}")).into())
    }

    /// One of this PC's own sounds, by its path in the media scheme.
    pub fn sound(&self, path: &str) -> Option<Vec<u8>> {
        if let Some(key) = path.strip_prefix(SPOKEN) {
            return fs::read(self.piper.kept(key)?.file).ok();
        }
        self.listening.taken(path)
    }

    /// What was heard and said here was of who signs out; the voices are nobody's. Blocking.
    pub fn forget(&self) {
        self.listening.forget();
        self.piper.forget_spoken();
    }
}

/// The server's answer to who may say aloud what it says, which is this core and never a page: it gives away what a
/// dictation asks.
pub async fn asked(backend: &Backend, request: &ApiRequest) -> Result<Reply, StudyAidError> {
    let fill = |ours: RequestBuilder| {
        let ours = ours.header(ACCEPT, RECIPE);
        match &request.body {
            Some(body) => ours.json(body),
            None => ours,
        }
    };
    (backend.whole(request.method.into(), &request.path, fill)).await
}

/// The sound of what `request` answers to say (a word, a card, a turn of a conversation).
pub async fn say(app: &AppHandle, request: ApiRequest) -> Result<Said, VoiceError> {
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let recipe: Recipe = asked(&backend, &request).await?.accepted()?.json()?;
    let handle = app.clone();
    let key = recipe.key.clone();
    let sound = blocking(move || Ok(handle.state::<Voice>().piper.speak(&recipe)?)).await;
    if matches!(sound, Err(VoiceError::VoiceMissing)) {
        fetch(app);
    }
    Ok(Said {
        path: format!("{SPOKEN}{key}"),
        seconds: sound?.seconds,
    })
}

/// The voices of the student's languages, the first ones first: what is not here starts to come.
pub fn ask(app: &AppHandle, voices: Vec<PiperVoice>) -> Standing {
    let voice = app.state::<Voice>();
    voice.piper.voices.ask(voices);
    fetch(app);
    voice.piper.voices.standing()
}

/// What was of who signed out goes. On a thread of its own: a sound may be being made.
pub fn signed_out(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(voice) = app.try_state::<Voice>() {
            voice.forget();
        }
    });
}

/// The module is off, or its server is another: no voice comes for it.
pub fn stop_fetching(app: &AppHandle) {
    if let Some(voice) = app.try_state::<Voice>() {
        voice.piper.voices.stop();
    }
}

fn fetch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let voices = &app.state::<Voice>().inner().piper.voices;
        voices.fetch(|| tell(&app, VOICES, voices.standing())).await;
    });
}

pub(super) fn tell(app: &AppHandle, event: &str, payload: impl Serialize + Clone) {
    if let Err(e) = app.emit_to(LABEL, event, payload) {
        log::warn!("studyAid's voice: {event} not sent: {e}");
    }
}

pub(super) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, VoiceError> + Send + 'static,
) -> Result<T, VoiceError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| VoiceError::Voice(e.to_string()))?
}
