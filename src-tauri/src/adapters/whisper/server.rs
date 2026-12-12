//! `SpeechToText` on the GPU pack (RF-58): the pack's `whisper-server.exe` as a child process on
//! 127.0.0.1 and a random port. It starts on the first dictation and is killed after the same `IDLE` as the CPU
//! model, so the GPU's memory and the RAM are free while not dictating (RNF-02).

use std::io::{BufRead, BufReader, Cursor};
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use reqwest::multipart::{Form, Part};
use serde::Deserialize;

use super::{IDLE, MIN_SAMPLES, trim_silence};
use crate::ports::PortError;
use crate::ports::speech::SpeechToText;

/// Process start, Vulkan init and the model into the GPU take ~1 s; a cold disk or a busy GPU more.
const STARTUP: Duration = Duration::from_secs(30);
/// A phrase takes ~0.2 s on the GPU: much longer means it hung.
const REQUEST: Duration = Duration::from_secs(20);
/// One `/health` call: a server that takes the connection and never answers must not hold the start forever.
const HEALTH: Duration = Duration::from_secs(2);

pub struct ServerStt {
    exe: PathBuf,
    model: PathBuf,
    running: Arc<Mutex<Option<Server>>>,
    uses: Arc<AtomicU64>,
    /// The GPU Vulkan picked, as its server's log names it, for Settings.
    device: Arc<Mutex<Option<String>>>,
}

struct Server {
    child: Child,
    url: String,
    #[cfg(windows)]
    _job: Option<crate::adapters::windows::job::Job>,
}

impl Drop for Server {
    fn drop(&mut self) {
        // Dropping the server: it may have exited already, and its Job Object ends it with Nexus anyway.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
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
            running: Arc::default(),
            uses: Arc::default(),
            device,
        }
    }

    fn with_server<T>(
        &self,
        run: impl FnOnce(&Server) -> Result<T, PortError>,
    ) -> Result<T, PortError> {
        let mut running = self.running.lock().unwrap();
        // None yet, or the last one exited.
        if running
            .as_mut()
            .is_none_or(|s| !matches!(s.child.try_wait(), Ok(None)))
        {
            *running = Some(self.start()?);
        }
        let result = run(running.as_ref().expect("started above"));
        if result.is_err() {
            // A crash or a hang: the next use starts a new one.
            running.take();
        }
        drop(running);
        self.release_later();
        result
    }

    fn start(&self) -> Result<Server, PortError> {
        let port = TcpListener::bind("127.0.0.1:0")
            .and_then(|listener| listener.local_addr())
            .map_err(|e| PortError::Unavailable(e.to_string()))?
            .port();
        let mut command = Command::new(&self.exe);
        command
            .args(["--host", "127.0.0.1", "--port", &port.to_string(), "-m"])
            .arg(&self.model)
            .args(["-l", "es", "-nt", "-nf", "-sns"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // CREATE_NO_WINDOW
        let mut child = command
            .spawn()
            .map_err(|e| PortError::Unavailable(format!("whisper-server did not start: {e}")))?;
        #[cfg(windows)]
        let job = crate::adapters::windows::job::Job::around(
            std::os::windows::io::AsRawHandle::as_raw_handle(&child),
        );
        // Read to the end, or the server blocks once the pipe fills. ggml names here the Vulkan device it uses:
        // with none (no Vulkan GPU, a broken driver) the server would quietly run on the CPU, slower than the CPU
        // path's small.
        let found: Arc<Mutex<Option<String>>> = Arc::default();
        let stderr = child.stderr.take().expect("piped stderr");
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
        let server = Server {
            child,
            url: format!("http://127.0.0.1:{port}"),
            #[cfg(windows)]
            _job: job,
        };
        wait_ready(server, &found)
    }

    fn release_later(&self) {
        let this_use = self.uses.fetch_add(1, Ordering::SeqCst) + 1;
        let (uses, running) = (self.uses.clone(), self.running.clone());
        thread::spawn(move || {
            thread::sleep(IDLE);
            if uses.load(Ordering::SeqCst) == this_use {
                running.lock().unwrap().take();
            }
        });
    }
}

/// Turned off or failed: the server stops now, not after `IDLE` (its folder can't be removed while it runs).
impl Drop for ServerStt {
    fn drop(&mut self) {
        self.running.lock().unwrap().take();
    }
}

/// Until `/health` answers; fails if the process exits, no Vulkan GPU was found or it takes over `STARTUP`.
fn wait_ready(mut server: Server, found: &Mutex<Option<String>>) -> Result<Server, PortError> {
    let started = Instant::now();
    let health = format!("{}/health", server.url);
    while started.elapsed() < STARTUP {
        if let Ok(Some(status)) = server.child.try_wait() {
            return Err(PortError::Unavailable(format!(
                "whisper-server exited ({status})"
            )));
        }
        let ready = tauri::async_runtime::block_on(async {
            reqwest::Client::new()
                .get(&health)
                .timeout(HEALTH)
                .send()
                .await
                .is_ok_and(|r| r.status().is_success())
        });
        if ready {
            return match found.lock().unwrap().is_some() {
                true => Ok(server),
                false => Err(PortError::Unavailable(
                    "Vulkan found no GPU: the graphics driver may be too old".into(),
                )),
            };
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err(PortError::Unavailable(
        "whisper-server did not start in time".into(),
    ))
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
            .filter(|l| !l.contains('\0') && whisper_rs::get_lang_id(l).is_some())
            .collect();
        let first = known.first().copied().unwrap_or("auto");
        let mut audio = trim_silence(samples).to_vec();
        if audio.len() < MIN_SAMPLES {
            audio.resize(MIN_SAMPLES, 0.0);
        }
        let wav = wav(&audio)?;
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

fn request(server: &Server, wav: &[u8], language: &str) -> Result<Transcript, PortError> {
    let form = Form::new()
        .part("file", Part::bytes(wav.to_vec()).file_name("phrase.wav"))
        .text("language", language.to_string())
        .text("response_format", "verbose_json")
        .text("temperature", "0")
        .text("temperature_inc", "0")
        .text("no_timestamps", "true")
        .text("suppress_nst", "true");
    tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .post(format!("{}/inference", server.url))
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
