//! Deepgram, only for meetings (RF-30): the final transcription of each recorded channel
//! (pre-recorded API) and the live captions while recording (`live`). The key lives only in the
//! `SecretStore` (RNF-05) and goes in the `Authorization` header, never in a URL or a log.

pub mod live;

use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use reqwest::StatusCode;
use serde::Deserialize;

use crate::ports::transcription::{Transcriber, Utterance};
use crate::ports::{PortError, SecretStore};

/// `SecretStore` entry of the key.
pub const KEY: &str = "deepgram.key";
/// Nova-3 with Spanish and English mixed; punctuation and numbers formatted.
const OPTIONS: &str = "model=nova-3&language=multi&smart_format=true";
const LISTEN: &str = "https://api.deepgram.com/v1/listen";
/// Uploading and transcribing a long meeting takes minutes.
const TIMEOUT: Duration = Duration::from_secs(30 * 60);

pub struct Deepgram {
    secrets: Arc<dyn SecretStore>,
    http: reqwest::Client,
}

impl Deepgram {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            secrets,
            http: reqwest::Client::builder()
                .timeout(TIMEOUT)
                .build()
                .expect("a plain HTTP client always builds"),
        }
    }

    /// Without a key nothing is transcribed yet: the meeting waits (`Unavailable`).
    pub fn key(&self) -> Result<String, PortError> {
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
    async fn transcribe(&self, wav: Vec<u8>, diarize: bool) -> Result<Vec<Utterance>, PortError> {
        let key = self.key()?;
        // `diarize_model`, as the app this replaces: the `diarize` boolean is deprecated.
        let diarize = if diarize { "&diarize_model=v2" } else { "" };
        let response = self
            .http
            .post(format!("{LISTEN}?{OPTIONS}&utterances=true{diarize}"))
            .header("Authorization", format!("Token {key}"))
            .header("Content-Type", "audio/wav")
            .body(wav)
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
        let body: Response = response
            .json()
            .await
            .map_err(|e| PortError::Failed(format!("Deepgram: {}", e.without_url())))?;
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
