//! Deepgram for meetings (RF-30) and the bar's dictation (RF-06): the final transcription of each recorded channel
//! (pre-recorded API), and the live captions and dictation (`live`). The key lives only in the
//! `SecretStore` (RNF-05) and goes in the `Authorization` header, never in a URL or a log.

pub mod live;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use reqwest::StatusCode;
use reqwest::header::CONTENT_LENGTH;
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
        Self::with_timeout(secrets, servers, TIMEOUT)
    }

    /// How long one upload may take: shorter only in the network tests.
    pub fn with_timeout(
        secrets: Arc<dyn SecretStore>,
        servers: Arc<McpServers>,
        timeout: Duration,
    ) -> Self {
        Self {
            secrets,
            servers,
            http: reqwest::Client::builder()
                .timeout(timeout)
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
        // A store that can't be read waits and retries like Deepgram down; only a missing key is `NoKey`.
        saved_key(self.secrets.as_ref())
            .map_err(|e| PortError::Unavailable(format!("Deepgram key not read: {e}")))?
            .ok_or_else(|| Trouble::NoKey.error("no key set"))
    }

    /// The tray and the Meetings view: "missing key" only when none is saved, never when the store failed.
    pub fn key_missing(&self) -> bool {
        self.key()
            .is_err_and(|e| Trouble::of(&e) == Some(Trouble::NoKey))
    }
}

/// The saved key, `None` only when the credential store has none. Logged without the value.
pub fn saved_key(secrets: &dyn SecretStore) -> Result<Option<String>, PortError> {
    match secrets.get(KEY) {
        Ok(Some(key)) if !key.is_empty() => {
            log::debug!("Deepgram key read from the credential store");
            Ok(Some(key))
        }
        Ok(_) => {
            log::debug!("no Deepgram key in the credential store");
            Ok(None)
        }
        Err(e) => {
            log::warn!("Deepgram key not read from the credential store: {e}");
            Err(e)
        }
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

/// No answer from Deepgram: retried later. A timeout may come after Deepgram transcribed (and charged) the upload,
/// and without its answer there is no request id to fetch the result by, so a timed out upload is sent once more
/// only; the Sync view's detail says it may have been charged.
fn unanswered(audio: &Path, e: reqwest::Error) -> PortError {
    let timeout = e.is_timeout();
    let error = e.without_url();
    if !timeout {
        return Trouble::Unreachable.error(error);
    }
    let marker = timed_out(audio);
    if marker.exists() {
        return Trouble::Other.error(format!(
            "{error}. It timed out twice and may have charged both uploads, so it isn't sent again by itself"
        ));
    }
    if let Err(e) = fs::write(&marker, b"") {
        log::warn!("a Deepgram timeout not remembered: {:?}", e.kind());
    }
    Trouble::Unreachable.error(format!(
        "{error}. Deepgram may have charged this upload already; it is sent once more only"
    ))
}

/// Beside the joined channel (`app.upload.flac` → `app.upload.timed-out`): its upload timed out once.
fn timed_out(audio: &Path) -> PathBuf {
    audio.with_extension("timed-out")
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
        audio: &Path,
        diarize: bool,
        language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        let key = self.key()?;
        // Streamed from the disk: a 3-hour channel is still ~100 MB as FLAC.
        let file = tokio::fs::File::open(audio)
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
        // Size and host only, never the key: enough to tell a proxy's or a fake's limit from Deepgram's own.
        let host = reqwest::Url::parse(&listen)
            .ok()
            .and_then(|url| url.host_str().map(str::to_string))
            .unwrap_or_default();
        log::info!(
            "Deepgram upload: {:.1} MB to {host}",
            size as f64 / 1_000_000.0
        );
        let response = self
            .http
            .post(format!(
                "{listen}?{OPTIONS}&language={language}&utterances=true{diarize}"
            ))
            .header("Authorization", format!("Token {key}"))
            .header("Content-Type", "audio/flac")
            .header(CONTENT_LENGTH, size)
            .body(reqwest::Body::from(file))
            .send()
            .await
            .map_err(|e| unanswered(audio, e))?;
        let status = response.status();
        if !status.is_success() {
            // Deepgram says why in its body (`err_code`, `err_msg`); no audio or transcript is in it.
            let body = response.text().await.unwrap_or_default();
            let body: String = body.chars().take(500).collect();
            log::warn!("Deepgram answered {status} to a {size} B upload to {host}: {body}");
            return Err(trouble(status).error(format!("answered {status}")));
        }
        // A connection cut while the answer arrives is retried like one that never connected; only an answer that
        // isn't Deepgram's JSON is a failure. Read apart: reqwest reports a body cut short as a decode error too.
        let bytes = response.bytes().await.map_err(|e| unanswered(audio, e))?;
        let body: Response = serde_json::from_slice(&bytes).map_err(|e| Trouble::Other.error(e))?;
        // Answered: a later upload of this meeting starts with its one retry again.
        let _ = fs::remove_file(timed_out(audio));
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
