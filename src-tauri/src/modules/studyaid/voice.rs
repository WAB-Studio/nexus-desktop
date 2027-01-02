//! studyAid's voice, all of it on this PC (RF-35): what the student says (`listening.rs`) and, here, what the server says
//! to say, as a sound the page plays through the media scheme: a person's recording when there is one, else an engine's.

use std::path::PathBuf;
use std::sync::Arc;

use reqwest::RequestBuilder;
use reqwest::header::ACCEPT;
use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager};
use tokio::sync::watch;

use super::listening::{Listening, Microphone};
use crate::adapters::piper::Piper;
use crate::adapters::piper::voices::{Standing, Voice as PiperVoice};
use crate::adapters::qwen::Qwen;
use crate::adapters::speaking::{Credit, Recipe, Sound, SpeakError, Speaker, Spoken};
use crate::adapters::studyaid::{ApiRequest, Backend, Reply, StudyAidError};
use crate::main_window::LABEL;
use crate::ports::PortError;
use crate::ports::speech::Listener;
use crate::settings::SettingsState;

/// To the window, a `Voices`, when it changes.
const VOICES: &str = "studyaid-voices";
/// A recipe's type (`SPOKEN_TYPE`, `app/shared/speech.ts`).
pub const RECIPE: &str = "application/vnd.studyaid.spoken+json";
/// This PC's own sounds, in the media scheme.
const SPOKEN: &str = "/voice/spoken/";
/// ONNX Runtime's library, beside `nexus.exe` (`tauri.release.json`), where Windows looks for what it needs too. Qwen's
/// server needs the same Visual C++ runtime.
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
    /// Whoever speaks in it, when it is a person.
    pub credit: Option<Credit>,
}

/// How what studyAid speaks with stands on this PC.
#[derive(Debug, Clone, Serialize)]
pub struct Voices {
    /// Piper's.
    #[serde(flatten)]
    piper: Standing,
    /// Qwen speaks, in the languages it knows.
    qwen: bool,
    /// Qwen says only what is new (`ahead.rs`).
    ahead: bool,
}

pub struct Voice {
    pub listening: Listening,
    pub qwen: Arc<Qwen>,
    piper: Arc<Piper>,
    speaker: Arc<Speaker>,
    /// What is made ahead, one thing at a time.
    pub(super) making: tokio::sync::Mutex<()>,
}

/// `stt` and `microphone`: as in `Listening::new`.
pub fn setup(app: &App, stt: Arc<dyn Listener>, microphone: Microphone) -> tauri::Result<()> {
    let resources = app.path().resource_dir()?;
    let dir = app.path().app_data_dir()?.join(super::ID);
    let listening = Listening::new(stt, microphone);
    let piper = Piper::new(resources.join(LIBRARY), dir.join("voices"));
    let qwen = Qwen::new(dir.join("qwen"), resources);
    let settings = app.state::<SettingsState>().get();
    qwen.choose(!settings.studyaid_piper);
    qwen.set_full(settings.studyaid_qwen_full);
    app.manage(Voice::new(listening, piper, qwen, dir.join("spoken")));
    Ok(())
}

impl Voice {
    /// `spoken`: where what was said is kept.
    pub fn new(listening: Listening, piper: Piper, qwen: Qwen, spoken: PathBuf) -> Self {
        let (piper, qwen) = (Arc::new(piper), Arc::new(qwen));
        Self {
            listening,
            speaker: Arc::new(Speaker::new(vec![qwen.clone(), piper.clone()], spoken)),
            qwen,
            piper,
            making: tokio::sync::Mutex::default(),
        }
    }

    /// What `recipe` sounds like: its recording, and who made it, or what the turns say when it can't be had.
    pub async fn sound(
        &self,
        backend: &Backend,
        recipe: Recipe,
    ) -> Result<(Sound, Option<Credit>), SpeakError> {
        if let Some(recording) = &recipe.recording
            && let Some(sound) = self.recorded(backend, &recording.id).await
        {
            return Ok((sound, Some(recording.credit.clone())));
        }
        if self.qwen.on_card() {
            self.fetch_clips(backend, &recipe).await;
        } else if self.qwen.ahead()
            && let Some(sound) = self.speaker.made_by(self.qwen.as_ref(), &recipe)
        {
            return Ok((sound, None));
        }
        let speaker = self.speaker.clone();
        let sound = tauri::async_runtime::spawn_blocking(move || speaker.speak(&recipe)).await;
        let sound = sound.map_err(|e| PortError::Failed(e.to_string()))??;
        Ok((sound, None))
    }

    /// Qwen says `recipes`, which are heard together, and keeps them unless it is `cut`.
    pub(super) async fn say_ahead(
        &self,
        backend: &Backend,
        recipes: Vec<Recipe>,
        cut: watch::Receiver<()>,
    ) -> Result<(), VoiceError> {
        let mut said = Vec::new();
        for recipe in recipes {
            if !self.qwen.speaks(&recipe.turns) || !self.qwen.has_memory() {
                return Ok(());
            }
            self.fetch_clips(backend, &recipe).await;
            let (qwen, mut cut) = (self.qwen.clone(), cut.clone());
            let say = move || Ok((qwen.say_until(&recipe.turns, &mut cut)?, recipe));
            let (clips, recipe) = blocking(say).await?;
            said.push((recipe, clips));
        }
        let (speaker, qwen) = (self.speaker.clone(), self.qwen.clone());
        let wanted = move || !cut.has_changed().unwrap_or(true);
        blocking(move || Ok(speaker.keep_ahead(qwen.as_ref(), said, wanted)?)).await
    }

    /// Those that Qwen needs for `recipe`.
    async fn fetch_clips(&self, backend: &Backend, recipe: &Recipe) {
        for spoken in self.qwen.lacks(&recipe.turns) {
            if let Err(e) = self.fetch_clip(backend, spoken).await {
                log::warn!("studyAid's voice {} did not come: {e}", spoken.voice);
            }
        }
    }

    async fn recorded(&self, backend: &Backend, id: &str) -> Option<Sound> {
        if let Some(sound) = self.speaker.recorded(id) {
            return Some(sound);
        }
        let request = ApiRequest::get(format!("/api/bank/{id}/audio"));
        let reply = backend.send(&request).await.ok()?;
        let reply = reply.accepted().ok()?;
        self.speaker.keep_recorded(id, &reply.kind, &reply.body)
    }

    async fn fetch_clip(&self, backend: &Backend, spoken: &Spoken) -> Result<(), PortError> {
        let request = ApiRequest::get(format!("/api/speech/clips/{}", spoken.voice));
        let reply = backend.send(&request).await.and_then(Reply::accepted);
        let reply = reply.map_err(|e| PortError::Unavailable(e.to_string()))?;
        self.qwen.keep_clip(spoken, &reply.body)
    }

    /// One of this PC's own sounds and its type, by its path in the media scheme.
    pub fn kept(&self, path: &str) -> Option<(&'static str, Vec<u8>)> {
        if let Some(name) = path.strip_prefix(SPOKEN) {
            let sound = self.speaker.kept(name)?;
            return Some((sound.kind, sound.bytes));
        }
        Some(("audio/flac", self.listening.taken(path)?))
    }

    fn voices(&self) -> Voices {
        Voices {
            piper: self.piper.voices.standing(),
            qwen: self.qwen.on_card() && self.qwen.ready(),
            ahead: self.qwen.ahead(),
        }
    }

    /// What was heard and said here was of who signs out; the voices are nobody's. Blocking.
    pub fn forget(&self) {
        self.listening.forget();
        self.qwen.cut();
        self.speaker.forget();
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
    let said = app.state::<Voice>().sound(&backend, recipe).await;
    if matches!(said, Err(SpeakError::NotHere)) {
        fetch(app);
    }
    let (sound, credit) = said?;
    Ok(Said {
        path: format!("{SPOKEN}{}", sound.name),
        credit,
    })
}

/// The voices of the student's languages, the first ones first: what is not here starts to come.
pub fn ask(app: &AppHandle, voices: Vec<PiperVoice>) -> Voices {
    let voice = app.state::<Voice>();
    voice.piper.voices.ask(voices);
    fetch(app);
    voice.voices()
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
        voice.qwen.cut();
    }
    with_qwen(app, |qwen| qwen.rest());
}

/// On a thread of its own: it waits for the sound being made.
pub fn with_qwen(app: &AppHandle, task: impl FnOnce(&Qwen) + Send + 'static) {
    let qwen = app.try_state::<Voice>().map(|voice| voice.qwen.clone());
    if let Some(qwen) = qwen {
        tauri::async_runtime::spawn_blocking(move || task(&qwen));
    }
}

fn fetch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let voices = &app.state::<Voice>().inner().piper.voices;
        voices.fetch(|| tell_standing(&app)).await;
    });
}

pub(super) fn tell_standing(app: &AppHandle) {
    tell(app, VOICES, app.state::<Voice>().voices());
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
