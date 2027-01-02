//! `SpeechToText` on the GPU pack (RF-58): the pack's `whisper-server.exe` as a child process on
//! 127.0.0.1 and a random port. It starts on the first dictation and is killed a minute after the last, as the CPU
//! model is let go, so the GPU's memory and the RAM are free while not dictating (RNF-02).

use std::io::{BufRead, BufReader, Cursor};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use reqwest::multipart::{Form, Part};
use serde::Deserialize;

use super::{language_known, phrase};
use crate::adapters::local_server::LocalServer;
use crate::adapters::resident::Resident;
use crate::adapters::wait;
use crate::ports::PortError;
use crate::ports::speech::SpeechToText;

/// Process start, Vulkan init and the model into the GPU take ~1 s; a cold disk or a busy GPU more.
const STARTUP: Duration = Duration::from_secs(30);
/// A phrase takes ~0.2 s on the GPU: much longer means it hung.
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
    text: String,
    #[serde(default)]
    language_probabilities: std::collections::HashMap<String, f32>,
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

impl SpeechToText for ServerStt {
    fn prepare(&self) -> Result<(), PortError> {
        self.with_server(|_| Ok(()))
    }

    fn transcribe(&self, samples: &[f32], languages: &[&str]) -> Result<String, PortError> {
        // As the CPU path: unknown tags (and any with a NUL) are dropped, and with none left Whisper detects.
        let known: Vec<&str> = languages
            .iter()
            .copied()
            .filter(|language| language_known(language))
            .collect();
        let first = known.first().copied().unwrap_or("auto");
        let wav = wav(&phrase(samples))?;
        self.with_server(|server| {
            let transcript = request(server, &wav, first)?;
            // The server's language probabilities come from the same pass; another pass only if the other
            // language is more likely, as on the CPU.
            let probability = |l: &&str| {
                transcript
                    .language_probabilities
                    .get(*l)
                    .copied()
                    .unwrap_or(0.0)
            };
            let likeliest = known
                .iter()
                .copied()
                .max_by(|a, b| probability(a).total_cmp(&probability(b)));
            match likeliest {
                Some(language) if known.len() > 1 && language != first => {
                    Ok(request(server, &wav, language)?.text.trim().to_string())
                }
                _ => Ok(transcript.text.trim().to_string()),
            }
        })
    }
}

fn request(server: &LocalServer, wav: &[u8], language: &str) -> Result<Transcript, PortError> {
    let form = Form::new()
        .part("file", Part::bytes(wav.to_vec()).file_name("phrase.wav"))
        .text("language", language.to_string())
        .text("response_format", "verbose_json")
        .text("temperature", "0")
        .text("temperature_inc", "0")
        .text("no_timestamps", "true")
        .text("suppress_nst", "true");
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
