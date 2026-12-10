//! Deepgram, only for meetings (RF-30): the final transcription of each recorded channel
//! (pre-recorded API) and the live captions while recording (`live`). The key lives only in the
//! `SecretStore` (RNF-05) and goes in the `Authorization` header, never in a URL or a log.

pub mod live;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use reqwest::StatusCode;
use reqwest::header::CONTENT_LENGTH;
use serde::Deserialize;

use super::mcp::McpServers;
use crate::ports::transcription::{Transcriber, Utterance};
use crate::ports::{PortError, SecretStore};

/// `SecretStore` entry of the key.
pub const KEY: &str = "deepgram.key";
/// The model in `OPTIONS`, as the meetings store records it (`transcription_runs.model`).
pub const MODEL: &str = "nova-3";
/// Nova-3, punctuation and numbers formatted; the language is added per request.
const OPTIONS: &str = "model=nova-3&smart_format=true";
/// Uploading and transcribing a long meeting takes minutes.
const TIMEOUT: Duration = Duration::from_secs(30 * 60);

pub struct Deepgram {
    secrets: Arc<dyn SecretStore>,
    /// Deepgram's base URL is `apps.deepgram` in `connections.json`, so the test MCP's fakes cover it (RNF-07).
    servers: Arc<McpServers>,
    http: reqwest::Client,
}

impl Deepgram {
    pub fn new(secrets: Arc<dyn SecretStore>, servers: Arc<McpServers>) -> Self {
        Self {
            secrets,
            servers,
            http: reqwest::Client::builder()
                .timeout(TIMEOUT)
                .build()
                .expect("a plain HTTP client always builds"),
        }
    }

    /// `<base>/v1/listen`; `wss` for the live captions.
    pub fn listen_url(&self, live: bool) -> Result<String, PortError> {
        let base = self.servers.app_url("deepgram")?;
        let base = if live {
            base.replacen("http", "ws", 1)
        } else {
            base
        };
        Ok(format!("{base}/v1/listen"))
    }

    /// Without a key nothing is transcribed yet: the meeting waits (`Unavailable`).
    pub fn key(&self) -> Result<String, PortError> {
        // Test mode: Deepgram is the fake, which takes the fakes' key; the real key never goes to it (RNF-07).
        if let Some(key) = self.servers.fake_key() {
            return Ok(key);
        }
        self.secrets
            .get(KEY)?
            .filter(|key| !key.is_empty())
            .ok_or_else(|| PortError::Unavailable("no Deepgram key".into()))
    }
}

#[derive(Deserialize)]
struct Response {
    results: Results,
}

#[derive(Deserialize)]
struct Results {
    #[serde(default)]
    utterances: Vec<Raw>,
}

#[derive(Deserialize)]
struct Raw {
    start: f64,
    end: f64,
    speaker: Option<u32>,
    transcript: String,
}

#[async_trait]
impl Transcriber for Deepgram {
    async fn transcribe(
        &self,
        wav: &Path,
        diarize: bool,
        language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        let key = self.key()?;
        // Streamed from the disk: a 3-hour channel is ~350 MB.
        let file = tokio::fs::File::open(wav)
            .await
            .map_err(|e| PortError::Failed(format!("disk: {e}")))?;
        let size = file
            .metadata()
            .await
            .map_err(|e| PortError::Failed(format!("disk: {e}")))?
            .len();
        // Only codes the view offers reach here (`start::LANGUAGES`); anything else mixes Spanish and English.
        let language = language.unwrap_or("multi");
        // `diarize_model`, as the app this replaces: the `diarize` boolean is deprecated.
        let diarize = if diarize { "&diarize_model=v2" } else { "" };
        let listen = self.listen_url(false)?;
        let response = self
            .http
            .post(format!(
                "{listen}?{OPTIONS}&language={language}&utterances=true{diarize}"
            ))
            .header("Authorization", format!("Token {key}"))
            .header("Content-Type", "audio/wav")
            .header(CONTENT_LENGTH, size)
            .body(reqwest::Body::from(file))
            .send()
            .await
            .map_err(|e| PortError::Unavailable(format!("Deepgram: {}", e.without_url())))?;
        let status = response.status();
        if !status.is_success() {
            // A bad key, no credit or Deepgram down can be fixed and retried; anything else is our request.
            let retry = status.is_server_error()
                || matches!(
                    status,
                    StatusCode::UNAUTHORIZED
                        | StatusCode::PAYMENT_REQUIRED
                        | StatusCode::FORBIDDEN
                        | StatusCode::REQUEST_TIMEOUT
                        | StatusCode::TOO_MANY_REQUESTS
                );
            let error = format!("Deepgram answered {status}");
            return Err(if retry {
                PortError::Unavailable(error)
            } else {
                PortError::Failed(error)
            });
        }
        // A connection cut while the answer arrives is retried like one that never connected; only an answer that
        // isn't Deepgram's JSON is a failure.
        let body: Response = response.json().await.map_err(|e| {
            let error = format!("Deepgram: {}", e.without_url());
            match e.is_decode() {
                true => PortError::Failed(error),
                false => PortError::Unavailable(error),
            }
        })?;
        Ok(body
            .results
            .utterances
            .into_iter()
            .map(|u| Utterance {
                start_ms: (u.start * 1000.0) as u64,
                end_ms: (u.end * 1000.0) as u64,
                speaker: u.speaker,
                text: u.transcript,
            })
            .collect())
    }
}
