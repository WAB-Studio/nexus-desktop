//! Whisper on the GPU pack (RF-58): the pack's `whisper-server.exe` as a child process on
//! 127.0.0.1 and a random port. It starts when something is to be heard and is killed a minute after the last, as the CPU
//! model is let go, so the GPU's memory and the RAM are free meanwhile (RNF-02).

use std::io::{BufRead, BufReader, Cursor};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use reqwest::multipart::{Form, Part};
use serde::Deserialize;

use super::model::WhisperModel;
use super::{Tokens, window, words};
use crate::adapters::local_server::LocalServer;
use crate::adapters::resident::Resident;
use crate::adapters::wait;
use crate::ports::PortError;
use crate::ports::speech::{Heard, Hearing, Listener};

/// Process start, Vulkan init and the model into the GPU take ~1 s; a cold disk or a busy GPU more.
const STARTUP: Duration = Duration::from_secs(30);
/// Half a minute of speech takes under a second on the GPU: much longer means it hung.
const REQUEST: Duration = Duration::from_secs(20);

pub struct ServerStt {
    exe: PathBuf,
    model: PathBuf,
    running: Resident<LocalServer>,
    /// The GPU Vulkan picked, as its server's log names it, for Settings.
    device: Arc<Mutex<Option<String>>>,
}

#[derive(Deserialize)]
struct Transcript {
    segments: Vec<Segment>,
}

#[derive(Deserialize)]
struct Segment {
    text: String,
    #[serde(default)]
    words: Vec<Piece>,
}

/// A token, for all that it is called a word there.
#[derive(Deserialize)]
struct Piece {
    word: String,
    probability: f32,
}

impl Segment {
    /// A token that holds part of a character comes broken (U+FFFD): what it and the broken ones after it say is taken
    /// from the whole text, up to the next that is not.
    fn tokens(&self) -> Tokens {
        let broken = |piece: &Piece| piece.word.contains(char::REPLACEMENT_CHARACTER);
        let mut rest = self.text.as_str();
        let mut tokens = Tokens::new();
        let mut in_run = false;
        for (at, piece) in self.words.iter().enumerate() {
            let said = match (broken(piece), in_run) {
                (false, _) => piece.word.as_str(),
                (true, true) => "",
                (true, false) => {
                    let next = self.words[at..].iter().find(|piece| !broken(piece));
                    let end = next.and_then(|next| {
                        let (from, _) = rest.char_indices().nth(1)?;
                        Some(from + rest[from..].find(&next.word)?)
                    });
                    &rest[..end.unwrap_or(rest.len())]
                }
            };
            in_run = broken(piece);
            rest = rest.strip_prefix(said).unwrap_or(rest);
            tokens.push((said.as_bytes().to_vec(), piece.probability));
        }
        tokens
    }
}

impl ServerStt {
    pub fn new(exe: PathBuf, model: PathBuf, device: Arc<Mutex<Option<String>>>) -> Self {
        Self {
            exe,
            model,
            running: Resident::default(),
            device,
        }
    }

    fn with_server<T>(
        &self,
        run: impl FnOnce(&LocalServer) -> Result<T, PortError>,
    ) -> Result<T, PortError> {
        self.running.with(
            // Unless it exited.
            LocalServer::running,
            || self.start(),
            |server| run(server),
        )
    }

    /// Fails if it does not answer in time or Vulkan found no GPU.
    fn start(&self) -> Result<LocalServer, PortError> {
        let mut command = Command::new(&self.exe);
        command.arg("-m").arg(&self.model);
        command.args(["-l", "es", "-nt", "-nf", "-sns"]);
        let mut server = LocalServer::start("whisper-server", command)?;
        // Read to the end, or the server blocks once the pipe fills. ggml names here the Vulkan device it uses:
        // with none (no Vulkan GPU, a broken driver) the server would quietly run on the CPU, slower than the CPU
        // path's small.
        let found: Arc<Mutex<Option<String>>> = Arc::default();
        let stderr = server.stderr();
        let (seen, device) = (found.clone(), self.device.clone());
        thread::spawn(move || {
            // By bytes: a line that isn't UTF-8 (a path) must not stop the reading.
            for line in BufReader::new(stderr).split(b'\n').map_while(Result::ok) {
                let line = String::from_utf8_lossy(&line);
                // `ggml_vulkan: 0 = AMD Radeon RX 9070 XT (AMD proprietary driver) | uma: 0 | ...`
                if let Some(name) = line
                    .strip_prefix("ggml_vulkan: 0 = ")
                    .and_then(|rest| rest.split(" (").next())
                {
                    *seen.lock().unwrap() = Some(name.to_string());
                    *device.lock().unwrap() = Some(name.to_string());
                }
            }
        });
        server.wait_ready(STARTUP)?;
        match found.lock().unwrap().is_some() {
            true => Ok(server),
            false => Err(PortError::Unavailable(
                "Vulkan found no GPU: the graphics driver may be too old".into(),
            )),
        }
    }
}

/// Turned off or failed: the server stops now, not a minute later (its folder can't be removed while it runs).
impl Drop for ServerStt {
    fn drop(&mut self) {
        self.running.release();
    }
}

impl Listener for ServerStt {
    fn hearing(&self) -> Option<Hearing> {
        let model = WhisperModel::at(&self.model)?.name();
        Some(Hearing { model, card: true })
    }

    fn prepare(&self) -> Result<(), PortError> {
        self.with_server(|_| Ok(()))
    }

    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
    ) -> Result<Heard, PortError> {
        words::hear(&self.model, samples, language, |audio, language| {
            let form = form(audio, language, prompt)?;
            let heard = self.with_server(|server| request(server, form))?;
            Ok(heard.segments.iter().flat_map(Segment::tokens).collect())
        })
    }
}

/// As the CPU is asked (`super::params`).
fn form(audio: &[f32], language: &str, prompt: Option<&str>) -> Result<Form, PortError> {
    let form = Form::new()
        .part("file", Part::bytes(wav(audio)?).file_name("phrase.wav"))
        .text("language", language.to_string())
        .text("response_format", "verbose_json")
        .text("temperature", "0")
        .text("temperature_inc", "0")
        .text("no_timestamps", "true")
        .text("suppress_nst", "true")
        .text("audio_ctx", window(audio.len()).to_string());
    Ok(match prompt {
        Some(prompt) => form.text("prompt", prompt.to_string()),
        None => form,
    })
}

fn request(server: &LocalServer, form: Form) -> Result<Transcript, PortError> {
    wait(async {
        reqwest::Client::new()
            .post(server.url("/inference"))
            .multipart(form)
            .timeout(REQUEST)
            .send()
            .await?
            .error_for_status()?
            .json::<Transcript>()
            .await
    })
    .map_err(|e| PortError::Failed(format!("whisper-server: {e}")))
}

/// 16-bit mono WAV at 16 kHz, what the server reads without ffmpeg.
fn wav(samples: &[f32]) -> Result<Vec<u8>, PortError> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 16_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut bytes = Cursor::new(Vec::new());
    let mut writer =
        hound::WavWriter::new(&mut bytes, spec).map_err(|e| PortError::Failed(e.to_string()))?;
    for sample in samples {
        writer
            .write_sample((sample.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16)
            .map_err(|e| PortError::Failed(e.to_string()))?;
    }
    writer
        .finalize()
        .map_err(|e| PortError::Failed(e.to_string()))?;
    Ok(bytes.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// RF-35: the card's server breaks the characters that two tokens share: what was said is whole all the same, and each
    /// token keeps how sure it was.
    #[test]
    fn what_two_tokens_share_is_not_lost() {
        let heard: Segment = serde_json::from_value(serde_json::json!({
            "text": " Мой дом, да",
            "words": [
                { "word": " Мой", "probability": 0.5 },
                { "word": " \u{FFFD}", "probability": 0.25 },
                { "word": "\u{FFFD}ом", "probability": 0.75 },
                { "word": ",", "probability": 0.5 },
                { "word": " да", "probability": 1.0 },
            ],
        }))
        .unwrap();
        let said = |text: &str, sure| (text.as_bytes().to_vec(), sure);
        let (first, rest) = (said(" Мой", 0.5), [said(",", 0.5), said(" да", 1.0)]);
        let shared = [said(" дом", 0.25), said("", 0.75)];
        assert_eq!(heard.tokens(), [&[first][..], &shared, &rest].concat());
    }
}
