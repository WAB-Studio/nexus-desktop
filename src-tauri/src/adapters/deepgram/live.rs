//! Deepgram's streaming API for the live captions and transcript (RF-30, RF-44): two-channel interleaved 16-bit
//! PCM at 16 kHz in (the others, then the microphone), text per channel out. Only for looking at while recording:
//! nothing it hears is kept.

use std::io;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::mpsc::UnboundedReceiver;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::{Error, Message};

use crate::modules::meetings::live::Trouble;

/// No diarization: captions don't need to tell voices apart, and it would cost more (RNF-18).
const OPTIONS: &str = "model=nova-3&language=multi&smart_format=true\
&interim_results=true&encoding=linear16&sample_rate=16000&channels=1";

/// Deepgram closes a stream that gets no audio for 10 s (a pause; nothing playing and no microphone).
const KEEP_ALIVE: Duration = Duration::from_secs(5);
/// A send stuck this long is a dead connection: the captions stop instead of the audio piling up for hours.
const SEND_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Deserialize)]
struct Heard {
    channel: Channel,
    #[serde(default)]
    is_final: bool,
    /// `[channel, channels]`.
    #[serde(default)]
    channel_index: Vec<usize>,
    /// Seconds of audio sent before this result began.
    #[serde(default)]
    start: f64,
}

/// One result: which channel (0 the others, 1 the microphone), its text, whether it is final, and when it began
/// in ms of audio sent.
pub struct Said<'a> {
    pub channel: usize,
    pub text: &'a str,
    pub is_final: bool,
    pub start_ms: u64,
}

#[derive(Deserialize)]
struct Channel {
    alternatives: Vec<Alternative>,
}

#[derive(Deserialize)]
struct Alternative {
    transcript: String,
}

/// Streams `audio` until its senders are gone, calling `heard` for each result.
/// An interim result is replaced by the next one; a final one stays. On failure, why, and the error's
/// text for the log. `listen`: `Deepgram::listen_url(true)`.
pub async fn stream(
    listen: &str,
    key: &str,
    audio: &mut UnboundedReceiver<Vec<i16>>,
    mut heard: impl FnMut(Said<'_>) + Send,
) -> Result<(), (Trouble, String)> {
    let mut request = format!("{listen}?{OPTIONS}")
        .into_client_request()
        .map_err(|e| (Trouble::Unreachable, e.to_string()))?;
    let token = HeaderValue::from_str(&format!("Token {key}")).map_err(|_| {
        (
            Trouble::Refused,
            "the Deepgram key has invalid characters".into(),
        )
    })?;
    request.headers_mut().insert("Authorization", token);
    // Meanwhile the audio waits in memory: a handshake that never ends must not hold it for the whole meeting.
    let (socket, _) = timeout(SEND_TIMEOUT * 3, tokio_tungstenite::connect_async(request))
        .await
        .map_err(|_| (Trouble::Unreachable, "Deepgram live: no handshake".into()))?
        .map_err(|e| (refusal(&e), format!("Deepgram live: {e}")))?;
    let (mut sink, mut results) = socket.split();

    let send = async move {
        loop {
            let message = match timeout(KEEP_ALIVE, audio.recv()).await {
                Ok(Some(samples)) => {
                    let bytes: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
                    Message::Binary(bytes.into())
                }
                Ok(None) => break,
                Err(_) => Message::Text(r#"{"type":"KeepAlive"}"#.into()),
            };
            timeout(SEND_TIMEOUT, sink.send(message))
                .await
                .map_err(|_| Error::Io(io::ErrorKind::TimedOut.into()))??;
        }
        // Deepgram sends what it still holds and closes.
        sink.send(Message::Text(r#"{"type":"CloseStream"}"#.into()))
            .await
    };
    let receive = async {
        while let Some(message) = results.next().await {
            let Message::Text(text) = message? else {
                continue;
            };
            // Other messages (metadata, speech started…) don't carry text.
            if let Ok(result) = serde_json::from_str::<Heard>(&text)
                && let Some(best) = result.channel.alternatives.first()
            {
                heard(Said {
                    channel: result.channel_index.first().copied().unwrap_or(0),
                    text: &best.transcript,
                    is_final: result.is_final,
                    start_ms: (result.start.max(0.0) * 1000.0) as u64,
                });
            }
        }
        Ok::<(), Error>(())
    };
    tokio::pin!(receive);
    // The first failure on either side ends both, so the caller goes on draining the audio. Once the audio is all
    // sent, Deepgram gets `SEND_TIMEOUT` to close: a connection that died as the meeting ended never closes, and
    // would hold its socket and the caption for as long as the app runs.
    let ended = tokio::select! {
        sent = send => match sent {
            Ok(()) => timeout(SEND_TIMEOUT, &mut receive)
                .await
                .unwrap_or_else(|_| Err(Error::Io(io::ErrorKind::TimedOut.into()))),
            Err(e) => Err(e),
        },
        // Closed while the meeting still records: the captions stopped.
        received = &mut receive => received.and(Err(Error::ConnectionClosed)),
    };
    ended.map_err(|e| (Trouble::Stopped, format!("Deepgram live: {e}")))
}

/// Why Deepgram didn't open the stream, from its HTTP answer to the upgrade.
fn refusal(e: &Error) -> Trouble {
    let Error::Http(response) = e else {
        return Trouble::Unreachable;
    };
    match response.status().as_u16() {
        401 | 403 => Trouble::Refused,
        402 => Trouble::NoCredit,
        429 => Trouble::RateLimited,
        _ => Trouble::Unreachable,
    }
}
