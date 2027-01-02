//! What the student says (RF-35): the page starts the microphone, then stops it and gets the text, or a recording the
//! server keeps with the words heard in it.

use std::io::{self, Cursor};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;

use reqwest::Method;
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::voice::{Voice, VoiceError, blocking, tell};
use crate::adapters::studyaid::Backend;
pub use crate::dictation::recorder::Microphone;
use crate::dictation::recorder::{RATE, Recorder};
use crate::dictation::{self, LocalModel, MIN_SAMPLES};
use crate::modules::meetings::flac;
use crate::ports::speech::{Heard, Listener};

/// To the window, a `Level`, ten times a second while it records.
const RECORDING: &str = "studyaid-recording";
/// To the window, a percent: how much of a long answer is written down.
const HEARING: &str = "studyaid-hearing";
/// The longest answer, a talk (`MOST_SECONDS`, `app/shared/recordings.ts`): what comes after is not kept.
const MOST_SECONDS: usize = 360;
/// The last answers, in the media scheme.
const TAKEN: &str = "/voice/taken/";
/// As many of them as this, in bytes, and always the last one: an exercise has several, each to be heard again.
const MOST_TAKEN: usize = 16 * 1024 * 1024;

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
    /// Plays it back, through the media scheme, until newer ones take its place.
    pub path: String,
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

pub struct Listening {
    stt: Arc<dyn Listener>,
    microphone: Microphone,
    recording: Mutex<Option<Recorder>>,
    waiting: Mutex<Option<Waiting>>,
    /// The last ones the server keeps, to be heard again, the newest at the end.
    taken: Mutex<Vec<(String, Vec<u8>)>>,
}

impl Listening {
    /// `stt` is studyAid's dictation engine: the Whisper model chosen in Settings. `microphone` is shared with the bar's.
    pub fn new(stt: Arc<dyn Listener>, microphone: Microphone) -> Self {
        Self {
            stt,
            microphone,
            recording: Mutex::default(),
            waiting: Mutex::default(),
            taken: Mutex::default(),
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
    /// write it down in (`WHISPER_PROMPTS`, `app/shared/recordings.ts`). `progress`: as in `Listener::words`.
    pub fn answer(
        &self,
        language: &str,
        prompt: Option<&str>,
        progress: &dyn Fn(u8),
    ) -> Result<Answer, VoiceError> {
        let Some(samples) = self.recorded()? else {
            return self.waiting(|waiting| match waiting {
                Waiting::Answer(answer) => Ok(answer),
                other => Err(other),
            });
        };
        // Kept all the same: what was said is still theirs.
        let heard = (self.stt.words(&samples, language, prompt, progress))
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
        self.take(recording.clone(), answer.flac);
        Ok(Take {
            recording,
            heard,
            path,
        })
    }

    fn take(&self, id: String, flac: Vec<u8>) {
        let mut taken = self.taken.lock().unwrap();
        taken.push((id, flac));
        while taken.len() > 1
            && taken.iter().map(|(_, flac)| flac.len()).sum::<usize>() > MOST_TAKEN
        {
            taken.remove(0);
        }
    }

    /// One of the last answers kept, by its path in the media scheme.
    pub fn taken(&self, path: &str) -> Option<Vec<u8>> {
        let id = path.strip_prefix(TAKEN)?;
        let taken = self.taken.lock().unwrap();
        (taken.iter().find(|(of, _)| of == id)).map(|(_, flac)| flac.clone())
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

    /// `cancel`, and the last answers kept.
    pub(super) fn forget(&self) {
        self.cancel();
        self.taken.lock().unwrap().clear();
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

/// The microphone, for an answer or a dictation.
pub fn start(app: &AppHandle) -> Result<(), VoiceError> {
    match dictation::local_model(app) {
        LocalModel::Here => {}
        LocalModel::Downloading => return Err(VoiceError::ModelDownloading),
        LocalModel::Missing => return Err(VoiceError::NoModel),
    }
    let window = app.clone();
    let level = move |level| tell(&window, RECORDING, level);
    app.state::<Voice>().listening.start(level)
}

/// Stops a dictation and gives its text. On a thread of its own, as an answer: waiting for Whisper's server from one of
/// the runtime's closes Nexus.
pub async fn write_down(app: &AppHandle, language: String) -> Result<String, VoiceError> {
    let app = app.clone();
    blocking(move || app.state::<Voice>().listening.stop(&language)).await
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
        let progress = |percent| tell(&handle, HEARING, percent);
        (voice.listening).answer(&language, prompt.as_deref(), &progress)
    };
    let answer = blocking(answer).await?;
    let backend = app.state::<Arc<Backend>>().inner().clone();
    app.state::<Voice>().listening.send(&backend, answer).await
}
