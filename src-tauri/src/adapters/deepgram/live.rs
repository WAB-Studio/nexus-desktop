//! Deepgram's streaming API for the live captions (RF-30): mono 16-bit PCM at 16 kHz in, text
//! out. Only for looking at while recording: nothing it hears is kept.

use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::mpsc::UnboundedReceiver;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::{Error, Message};

use crate::ports::PortError;

/// No diarization: captions don't need to tell voices apart, and it would cost more (RNF-18).
const OPTIONS: &str = "model=nova-3&language=multi&smart_format=true\
&interim_results=true&encoding=linear16&sample_rate=16000&channels=1";

#[derive(Deserialize)]
struct Heard {
    channel: Channel,
    #[serde(default)]
    is_final: bool,
}

#[derive(Deserialize)]
struct Channel {
    alternatives: Vec<Alternative>,
}

#[derive(Deserialize)]
struct Alternative {
    transcript: String,
}

/// Streams `audio` until its senders are gone, calling `heard(text, is_final)` for each result.
/// An interim result is replaced by the next one; a final one stays.
/// `listen`: `Deepgram::listen_url(true)`.
pub async fn stream(
    listen: &str,
    key: &str,
    mut audio: UnboundedReceiver<Vec<i16>>,
    mut heard: impl FnMut(&str, bool) + Send,
) -> Result<(), PortError> {
    let mut request = format!("{listen}?{OPTIONS}")
        .into_client_request()
        .map_err(|e| PortError::Failed(e.to_string()))?;
    let token = HeaderValue::from_str(&format!("Token {key}"))
        .map_err(|_| PortError::Failed("the Deepgram key has invalid characters".into()))?;
    request.headers_mut().insert("Authorization", token);
    let (socket, _) = tokio_tungstenite::connect_async(request)
        .await
        .map_err(|e| PortError::Unavailable(format!("Deepgram live: {e}")))?;
    let (mut sink, mut results) = socket.split();

    let send = async move {
        while let Some(samples) = audio.recv().await {
            let bytes: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
            sink.send(Message::Binary(bytes.into())).await?;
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
                heard(&best.transcript, result.is_final);
            }
        }
        Ok::<(), Error>(())
    };
    let (sent, received) = tokio::join!(send, receive);
    sent.and(received)
        .map_err(|e| PortError::Unavailable(format!("Deepgram live: {e}")))
}
