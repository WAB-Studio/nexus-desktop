//! What this PC says and hears for studyAid (RF-35): the `say`, `hear` and `prepare` of the queue (`app/shared/work.ts`),
//! each done by the module that does it, Qwen or Piper and Whisper, which do not know who asks. The server says in which
//! voice, and what this one cannot do it asks in another way, or of another computer.

use std::fs;
use std::io::Cursor;
use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use hound::WavReader;
use serde::{Deserialize, Serialize};
use tauri::{App, AppHandle, Emitter, Manager};
use tokio::sync::{Notify, watch};

use super::microphone::{Microphone, Open};
use crate::adapters::piper::Piper;
use crate::adapters::piper::voices::{Progress, Voice as PiperVoice};
use crate::adapters::qwen::Qwen;
use crate::adapters::speaking::{Clip, PiperTurn, QwenTurn, sound};
use crate::adapters::studyaid::{ApiRequest, Backend, Reply};
use crate::dictation;
use crate::main_window::LABEL;
use crate::ports::PortError;
use crate::ports::speech::{Heard, Hearing, Listener};
use crate::settings::SettingsState;

/// To the window, a `Coming`, when it changes.
const COMING: &str = "studyaid-coming";
/// ONNX Runtime's library, beside `nexus.exe` (`tauri.release.json`), where Windows looks for what it needs too. Qwen's
/// server needs the same Visual C++ runtime.
const LIBRARY: &str = "onnxruntime.dll";

/// What it can do now (`Abilities`).
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Abilities {
    qwen: Option<&'static str>,
    piper: Vec<String>,
    whisper: Option<Hearing>,
}

/// Sounds to make, which are heard together: all or none.
#[derive(Debug, Deserialize)]
#[serde(tag = "engine", content = "sounds", rename_all = "lowercase")]
pub enum Say {
    Qwen(Vec<Vec<QwenTurn>>),
    Piper(Vec<Vec<PiperTurn>>),
}

/// A block of a recording.
#[derive(Debug, Deserialize)]
pub struct Hear {
    /// BCP-47.
    language: String,
    /// A text in the style to write it down in.
    prompt: Option<String>,
    /// A WAV, in base64.
    audio: String,
}

/// What is on its way to this PC to speak and listen with, for the page.
#[derive(Debug, Clone, Serialize)]
pub struct Coming {
    voice: Option<Progress>,
    /// The last try left some voices without coming.
    failed: bool,
    whisper: bool,
}

pub struct Voice {
    pub microphone: Open,
    pub qwen: Arc<Qwen>,
    piper: Arc<Piper>,
    ears: Arc<dyn Listener>,
    /// What it can do may have changed.
    pub changed: Notify,
}

/// `ears`: the Whisper chosen in Settings. `microphone` is shared with the bar's.
pub fn setup(app: &App, ears: Arc<dyn Listener>, microphone: Microphone) -> tauri::Result<()> {
    let resources = app.path().resource_dir()?;
    let dir = app.path().app_data_dir()?.join(super::ID);
    // The sounds earlier versions kept, which are the server's now.
    let _ = fs::remove_dir_all(dir.join("spoken"));
    let piper = Piper::new(resources.join(LIBRARY), dir.join("voices"));
    let qwen = Qwen::new(dir.join("qwen"), resources);
    let settings = app.state::<SettingsState>().get();
    qwen.choose(!settings.studyaid_piper);
    qwen.set_full(settings.studyaid_qwen_full);
    app.manage(Arc::new(Voice::new(ears, microphone, piper, qwen)));
    Ok(())
}

impl Voice {
    pub fn new(
        ears: Arc<dyn Listener>,
        microphone: Microphone,
        piper: Piper,
        qwen: Qwen,
    ) -> Self {
        Self {
            microphone: Open::new(microphone),
            qwen: Arc::new(qwen),
            piper: Arc::new(piper),
            ears,
            changed: Notify::new(),
        }
    }

    pub async fn can(&self) -> Result<Abilities, PortError> {
        let (qwen, piper, ears) = (self.qwen.clone(), self.piper.clone(), self.ears.clone());
        let can = move || {
            Ok(Abilities {
                qwen: qwen.speaks_on(),
                piper: piper.voices.here(),
                whisper: ears.hearing(),
            })
        };
        blocking(can).await
    }

    /// Each sound, in FLAC. Left before it ends, it is not said.
    pub async fn say(&self, backend: &Backend, say: Say) -> Result<Vec<Vec<u8>>, PortError> {
        match say {
            Say::Piper(sounds) => {
                let piper = self.piper.clone();
                blocking(move || said(&sounds, |turns| piper.say(turns))).await
            }
            Say::Qwen(sounds) => {
                let mut cut = self.qwen.cuts();
                for turn in self.qwen.lacks(sounds.iter().flatten()) {
                    self.fetch_clip(backend, turn).await?;
                }
                // Closed with this.
                let (_wanted, mut unwanted) = watch::channel(());
                let qwen = self.qwen.clone();
                let say = move || {
                    said(&sounds, |turns| qwen.say(turns, &mut cut, &mut unwanted))
                };
                blocking(say).await
            }
        }
    }

    async fn fetch_clip(&self, backend: &Backend, turn: &QwenTurn) -> Result<(), PortError> {
        let request = ApiRequest::get(format!("/api/speech/clips/{}", turn.voice));
        let reply = backend.send(&request).await.and_then(Reply::accepted);
        let reply = reply.map_err(|e| PortError::Unavailable(e.to_string()))?;
        self.qwen.keep_clip(turn, &reply.body)
    }

    /// Nothing of it is kept.
    pub async fn hear(&self, block: Hear) -> Result<Heard, PortError> {
        let ears = self.ears.clone();
        let hear = move || {
            let samples = samples_of(&block.audio).ok_or_else(|| PortError::Failed("not a block".into()))?;
            ears.words(&samples, &block.language, block.prompt.as_deref())
        };
        blocking(hear).await
    }

    /// Qwen starts on the card, and not at the first thing to say.
    pub async fn prepare_to_say(&self) -> Result<(), PortError> {
        let qwen = self.qwen.clone();
        blocking(move || {
            qwen.prepare();
            Ok(())
        })
        .await
    }

    pub async fn prepare_to_hear(&self) -> Result<(), PortError> {
        let ears = self.ears.clone();
        blocking(move || ears.prepare()).await
    }

    /// Piper's voices to have, in the order they should come. Whether to `fetch` them.
    pub fn ask(&self, voices: Vec<PiperVoice>) -> bool {
        self.piper.voices.ask(voices)
    }

    /// `changed`: as it goes.
    pub async fn fetch(&self, changed: impl Fn()) {
        self.piper.voices.fetch(changed).await;
    }
}

fn said<Turn>(
    sounds: &[Vec<Turn>],
    mut say: impl FnMut(&[Turn]) -> Result<Vec<Clip>, PortError>,
) -> Result<Vec<Vec<u8>>, PortError> {
    sounds.iter().map(|turns| sound(say(turns)?)).collect()
}

fn samples_of(audio: &str) -> Option<Vec<f32>> {
    let wav = BASE64.decode(audio).ok()?;
    let samples = WavReader::new(Cursor::new(wav)).ok()?.into_samples::<i16>();
    samples
        .map(|sample| Some(f32::from(sample.ok()?) / 32_768.0))
        .collect()
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, PortError> + Send + 'static,
) -> Result<T, PortError> {
    let done = tokio::task::spawn_blocking(work).await;
    done.map_err(|e| PortError::Failed(e.to_string()))?
}

/// The voices that are to come, or those that did not.
pub fn fetch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let voice = app.state::<Arc<Voice>>().inner().clone();
        voice.fetch(|| changed(&app)).await;
    });
}

pub fn coming(app: &AppHandle) -> Coming {
    let (voice, failed) = app.state::<Arc<Voice>>().piper.voices.coming();
    let whisper = dictation::model_is_coming(app);
    Coming {
        voice,
        failed,
        whisper,
    }
}

/// What this PC speaks and listens with changed, or comes: the page shows it, and the server learns what it can do.
pub fn changed(app: &AppHandle) {
    let Some(voice) = app.try_state::<Arc<Voice>>() else {
        return;
    };
    voice.changed.notify_one();
    if app.try_state::<dictation::Dictation>().is_some()
        && let Err(e) = app.emit_to(LABEL, COMING, coming(app))
    {
        log::warn!("studyAid's voice: {COMING} not sent: {e}");
    }
}

/// The module is off, or its server is another: no voice comes for it, and nothing is being said.
pub fn stop(app: &AppHandle) {
    if let Some(voice) = app.try_state::<Arc<Voice>>() {
        voice.piper.voices.stop();
        voice.qwen.cut();
    }
    with_qwen(app, |qwen| qwen.rest());
}

/// On a thread of its own: it waits for the sound being made.
pub fn with_qwen(app: &AppHandle, task: impl FnOnce(&Qwen) + Send + 'static) {
    let voice = app.try_state::<Arc<Voice>>();
    if let Some(qwen) = voice.map(|voice| voice.qwen.clone()) {
        tauri::async_runtime::spawn_blocking(move || task(&qwen));
    }
}
