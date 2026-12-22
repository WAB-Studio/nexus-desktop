//! studyAid's voice, all of it on this PC (RF-35). Listening: the page starts the microphone, then stops it and gets the
//! text, or a recording the server keeps with the words heard in it. Speaking: what the server says to say, as a sound
//! the page plays through the media scheme.

use std::fs;
use std::io::{self, Cursor};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;

use reqwest::header::ACCEPT;
use reqwest::multipart::{Form, Part};
use reqwest::{Method, RequestBuilder};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{App, AppHandle, Emitter, Manager};

use crate::adapters::piper::voices::{Standing, Voice as PiperVoice};
use crate::adapters::piper::{Piper, Recipe, SpeakError};
use crate::adapters::studyaid::{ApiRequest, Backend, Reply, StudyAidError};
pub use crate::dictation::recorder::Microphone;
use crate::dictation::recorder::{RATE, Recorder};
use crate::dictation::{self, LocalModel, MIN_SAMPLES};
use crate::main_window::LABEL;
use crate::modules::meetings::flac;
use crate::ports::PortError;
use crate::ports::speech::{Heard, Listener};

/// To the window, a `Level`, ten times a second while it records.
const RECORDING: &str = "studyaid-recording";
/// To the window, a `Standing`, when it changes.
const VOICES: &str = "studyaid-voices";
/// A recipe's type (`SPOKEN_TYPE`, `app/shared/speech.ts`).
pub const RECIPE: &str = "application/vnd.studyaid.spoken+json";
/// The longest answer: what comes after is not kept.
const MOST_SECONDS: usize = 180;
/// This PC's own sounds, in the media scheme.
const SPOKEN: &str = "/voice/spoken/";
const TAKEN: &str = "/voice/taken/";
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
    fn microphone(error: PortError) -> Self {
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

#[derive(Debug, Clone, Serialize)]
pub struct Level {
    /// Since it started.
    pub seconds: f64,
    /// The loudest of this moment, in dBFS: 0 is the most there is.
    pub db: f32,
    /// It has the longest answer there is: nothing more is kept, and it waits to be stopped.
    pub full: bool,
}

/// A recording the server keeps (`KeptRecording`, `app/shared/recordings.ts`).
#[derive(Debug, Clone, Serialize)]
pub struct Take {
    pub recording: String,
    /// As the server keeps it; `null` when it could not be heard.
    pub heard: Value,
    /// Plays it back, through the media scheme, until the next one.
    pub path: String,
}

/// A sound ready to play.
#[derive(Debug, Clone, Serialize)]
pub struct Said {
    /// For the media scheme.
    pub path: String,
    /// How long it is, which is what shadowing compares with.
    pub seconds: f64,
}

/// An answer as it goes to the server (`RecordingPart`, `app/shared/recordings.ts`).
pub struct Answer {
    flac: Vec<u8>,
    part: String,
}

impl Answer {
    fn new(samples: &[f32], language: &str, heard: Option<Heard>) -> io::Result<Self> {
        let samples = samples.iter().map(|s| (s * 32_768.0) as i16);
        let mut flac = Cursor::new(Vec::new());
        flac::encode(&mut flac, 1, RATE, samples)?;
        Ok(Self {
            flac: flac.into_inner(),
            part: json!({ "language": language, "heard": heard }).to_string(),
        })
    }

    fn form(&self) -> Form {
        let audio = Part::bytes(self.flac.clone()).file_name("answer.flac");
        let audio = audio.mime_str("audio/flac").expect("a valid type");
        Form::new()
            .part("audio", audio)
            .text("recording", self.part.clone())
    }
}

/// What was said and is not where it goes yet: stopping again tries again.
enum Waiting {
    /// Its text could not be written down.
    Dictation(Vec<f32>),
    /// The server does not have it.
    Answer(Answer),
}

pub struct Voice {
    stt: Arc<dyn Listener>,
    microphone: Microphone,
    recording: Mutex<Option<Recorder>>,
    waiting: Mutex<Option<Waiting>>,
    /// The last one it keeps, to be heard again.
    taken: Mutex<Option<(String, Vec<u8>)>>,
    piper: Piper,
}

/// `stt` is studyAid's dictation engine: the Whisper model chosen in Settings. `microphone` is shared with the bar's.
pub fn setup(app: &App, stt: Arc<dyn Listener>, microphone: Microphone) -> tauri::Result<()> {
    let library = app.path().resource_dir()?.join(LIBRARY);
    let dir = app.path().app_data_dir()?.join(super::ID);
    app.manage(Voice::new(stt, microphone, Piper::new(library, &dir)));
    Ok(())
}

impl Voice {
    pub fn new(stt: Arc<dyn Listener>, microphone: Microphone, piper: Piper) -> Self {
        Self {
            stt,
            microphone,
            recording: Mutex::default(),
            waiting: Mutex::default(),
            taken: Mutex::default(),
            piper,
        }
    }

    /// Returns once the microphone gives sound. A second start keeps the recording under way. `level` runs on the
    /// recording's thread.
    pub fn start(&self, level: impl Fn(Level) + Send + 'static) -> Result<(), VoiceError> {
        let (opened, first) = mpsc::channel();
        let mut meter = Meter::default();
        let tap = Box::new(move |read: &[i16]| {
            // Only the first one is waited for.
            let _ = opened.send(());
            if let Some(now) = meter.push(read) {
                level(now);
            }
        });
        {
            let mut recording = self.recording.lock().unwrap();
            if recording.is_some() {
                return Ok(());
            }
            let recorder = self.microphone.record(MOST_SECONDS, tap);
            *recording = Some(recorder.ok_or(VoiceError::MicrophoneInUse)?);
        }
        self.waiting.lock().unwrap().take();
        // With no lock held: Windows may take its time to open it, and the student may stop meanwhile.
        if first.recv().is_err() {
            // The recording's end says why there was no sound.
            self.recorded()?;
            return Err(VoiceError::NotRecording);
        }
        // The model loads while the student speaks.
        let stt = self.stt.clone();
        thread::spawn(move || {
            if let Err(e) = stt.prepare() {
                log::warn!("whisper model not loaded: {e}");
            }
        });
        Ok(())
    }

    /// What was recorded; `None` when nothing was recording.
    fn recorded(&self) -> Result<Option<Vec<f32>>, VoiceError> {
        // Its lock is not held while the microphone stops.
        let recorder = self.recording.lock().unwrap().take();
        let Some(recorder) = recorder else {
            return Ok(None);
        };
        let samples = recorder.stop();
        let samples = samples.map_err(VoiceError::microphone)?;
        match samples.len() {
            ..MIN_SAMPLES => Err(VoiceError::NothingRecorded),
            _ => Ok(Some(samples)),
        }
    }

    /// The text of a dictation, which is not kept once it is written down. Blocking. `language` is the page's BCP-47 tag (`es-ES`); Whisper
    /// takes its ISO 639-1 part.
    pub fn stop(&self, language: &str) -> Result<String, VoiceError> {
        let samples = match self.recorded()? {
            Some(samples) => samples,
            None => self.waiting(|waiting| match waiting {
                Waiting::Dictation(samples) => Ok(samples),
                other => Err(other),
            })?,
        };
        let language = primary(language);
        match self.stt.transcribe(&samples, &[&language]) {
            Ok(text) => Ok(text.trim().to_string()),
            Err(e) => {
                *self.waiting.lock().unwrap() = Some(Waiting::Dictation(samples));
                Err(VoiceError::Transcription(e.to_string()))
            }
        }
    }

    /// Takes what waits if it is of the kind asked for.
    fn waiting<T>(
        &self,
        kind: impl FnOnce(Waiting) -> Result<T, Waiting>,
    ) -> Result<T, VoiceError> {
        let mut waiting = self.waiting.lock().unwrap();
        match waiting.take().map(kind) {
            Some(Ok(mine)) => Ok(mine),
            other => {
                *waiting = other.and_then(Result::err);
                Err(VoiceError::NotRecording)
            }
        }
    }

    /// Ends an answer and hears it, or takes the one still waiting. Blocking. `prompt`: a text in the style Whisper should
    /// write it down in (`WHISPER_PROMPTS`, `app/shared/recordings.ts`).
    pub fn answer(&self, language: &str, prompt: Option<&str>) -> Result<Answer, VoiceError> {
        let Some(samples) = self.recorded()? else {
            return self.waiting(|waiting| match waiting {
                Waiting::Answer(answer) => Ok(answer),
                other => Err(other),
            });
        };
        // Kept all the same: what was said is still theirs.
        let heard = (self.stt.words(&samples, language, prompt))
            .inspect_err(|e| log::warn!("studyAid: an answer could not be heard: {e}"));
        Answer::new(&samples, language, heard.ok())
            .map_err(|e| VoiceError::Transcription(e.to_string()))
    }

    /// Gives an answer to the server, or keeps it waiting.
    pub async fn send(&self, backend: &Backend, answer: Answer) -> Result<Take, VoiceError> {
        #[derive(Deserialize)]
        struct Kept {
            recording: String,
            heard: Value,
        }
        let path = "/api/speech/recordings";
        let sent = backend.whole(Method::POST, path, |request| {
            request.multipart(answer.form())
        });
        let kept = sent.await.and_then(|reply| reply.accepted()?.json());
        let Kept { recording, heard } = match kept {
            Ok(kept) => kept,
            Err(e) => {
                *self.waiting.lock().unwrap() = Some(Waiting::Answer(answer));
                return Err(e.into());
            }
        };
        let path = format!("{TAKEN}{recording}");
        *self.taken.lock().unwrap() = Some((recording.clone(), answer.flac));
        Ok(Take {
            recording,
            heard,
            path,
        })
    }

    /// Drops a recording and what waits, as when Nexus's window closes.
    pub fn cancel(&self) {
        self.waiting.lock().unwrap().take();
        let recorder = self.recording.lock().unwrap().take();
        if let Some(recorder) = recorder {
            // Its audio is not wanted, and nobody waits for the microphone.
            thread::spawn(move || recorder.stop());
        }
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
        let id = path.strip_prefix(TAKEN)?;
        let taken = self.taken.lock().unwrap();
        (taken.as_ref().filter(|(of, _)| of == id)).map(|(_, flac)| flac.clone())
    }
}

#[derive(Default)]
struct Meter {
    samples: usize,
    since: usize,
    loudest: u16,
}

impl Meter {
    fn push(&mut self, read: &[i16]) -> Option<Level> {
        let most = MOST_SECONDS * RATE;
        let was_full = self.samples >= most;
        self.samples += read.len();
        self.since += read.len();
        let loudest = read.iter().map(|s| s.unsigned_abs()).max().unwrap_or(0);
        self.loudest = self.loudest.max(loudest);
        let full = self.samples >= most;
        if was_full || (!full && self.since < RATE / 10) {
            return None;
        }
        self.since = 0;
        let loudest = std::mem::take(&mut self.loudest).max(1);
        Some(Level {
            seconds: self.samples.min(most) as f64 / RATE as f64,
            db: 20.0 * (f32::from(loudest) / 32_768.0).log10(),
            full,
        })
    }
}

fn primary(language: &str) -> String {
    let primary = language.split('-').next().unwrap_or_default();
    primary.to_lowercase()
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

fn fetch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let voices = &app.state::<Voice>().inner().piper.voices;
        voices.fetch(|| tell(&app, VOICES, voices.standing())).await;
    });
}

/// The microphone, for an answer or a dictation.
pub fn start(app: &AppHandle) -> Result<(), VoiceError> {
    match dictation::local_model(app) {
        LocalModel::Here => {}
        LocalModel::Downloading => return Err(VoiceError::ModelDownloading),
        LocalModel::Missing => return Err(VoiceError::NoModel),
    }
    let window = app.clone();
    let level = move |level| tell(&window, RECORDING, level);
    app.state::<Voice>().start(level)
}

/// Stops an answer and gives it to the server with the words heard in it.
pub async fn keep(
    app: &AppHandle,
    language: String,
    prompt: Option<String>,
) -> Result<Take, VoiceError> {
    let handle = app.clone();
    let answer = move || {
        let voice = handle.state::<Voice>();
        voice.answer(&language, prompt.as_deref())
    };
    let answer = blocking(answer).await?;
    let backend = app.state::<Arc<Backend>>().inner().clone();
    app.state::<Voice>().send(&backend, answer).await
}

fn tell(app: &AppHandle, event: &str, payload: impl Serialize + Clone) {
    if let Err(e) = app.emit_to(LABEL, event, payload) {
        log::warn!("studyAid's voice: {event} not sent: {e}");
    }
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, VoiceError> + Send + 'static,
) -> Result<T, VoiceError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| VoiceError::Voice(e.to_string()))?
}
