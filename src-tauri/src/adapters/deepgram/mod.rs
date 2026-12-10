//! Deepgram, only for meetings (RF-30): the final transcription of each recorded channel
//! (pre-recorded API) and the live captions while recording (`live`). The key lives only in the
//! `SecretStore` (RNF-05) and goes in the `Authorization` header, never in a URL or a log.

pub mod live;

use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use reqwest::StatusCode;
use serde::Deserialize;

use super::mcp::McpServers;
use crate::modules::meetings::live::Trouble;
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
            .ok_or_else(|| Trouble::NoKey.error("no key set"))
    }
}

/// MT's reasons: a bad key, no credit, too many requests or Deepgram down can be fixed and retried; anything
/// else is our request, refused.
fn trouble(status: StatusCode) -> Trouble {
    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => Trouble::Refused,
        StatusCode::PAYMENT_REQUIRED => Trouble::NoCredit,
        StatusCode::TOO_MANY_REQUESTS => Trouble::RateLimited,
        StatusCode::REQUEST_TIMEOUT => Trouble::Unreachable,
        s if s.is_server_error() => Trouble::Unreachable,
        _ => Trouble::Other,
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
        wav: Vec<u8>,
        diarize: bool,
        language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        let key = self.key()?;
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
            .body(wav)
            .send()
            .await
            .map_err(|e| Trouble::Unreachable.error(e.without_url()))?;
        let status = response.status();
        if !status.is_success() {
            return Err(trouble(status).error(format!("answered {status}")));
        }
        let body: Response = response
            .json()
            .await
            .map_err(|e| Trouble::Other.error(e.without_url()))?;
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
