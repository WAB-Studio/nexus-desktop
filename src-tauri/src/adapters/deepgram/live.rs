//! Deepgram's streaming API: 16-bit PCM at 16 kHz in, text out. The meetings' live captions and transcript (RF-30,
//! RF-44) send two interleaved channels (the others, then the microphone); the bar's dictation (RF-06) sends the
//! microphone alone. Nothing it hears is kept here.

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

/// Nova-3 with smart formatting (punctuation, numbers) and interim results, the two channels apart. Diarization
/// tells the others' voices apart (`diarize_model`, as the final transcription; `v2` isn't offered live); RNF-18
/// counts it. Deepgram can't diarize one channel only: the microphone's speakers are ignored.
const OPTIONS: &str = "model=nova-3&smart_format=true&diarize_model=latest\
&interim_results=true&encoding=linear16&sample_rate=16000&channels=2&multichannel=true";

/// The meetings' query for the Meetings language (`None` mixes Spanish and English). The default 10 ms
/// endpointing cuts a sentence at every breath; Deepgram recommends 100 ms when code-switching.
pub fn meeting_query(language: Option<&str>) -> String {
    match language {
        Some(language) => format!("{OPTIONS}&language={language}&endpointing=300"),
        None => format!("{OPTIONS}&language=multi&endpointing=100"),
    }
}

/// The dictation's query: one channel in Spanish and English mixed. A phrase ends at 300 ms of silence
/// (`speech_final`), or at 1 s with no new word (`UtteranceEnd`) where noise keeps the silence from being heard;
/// `vad_events` says as soon as speech starts.
pub const DICTATION_QUERY: &str = "model=nova-3&smart_format=true&interim_results=true&encoding=linear16&sample_rate=16000&channels=1&language=multi&endpointing=300&utterance_end_ms=1000&vad_events=true";

/// Deepgram closes a stream that gets no audio for 10 s (a pause; nothing playing and no microphone).
const KEEP_ALIVE: Duration = Duration::from_secs(5);
/// A send stuck this long is a dead connection: the captions stop instead of the audio piling up for hours.
const SEND_TIMEOUT: Duration = Duration::from_secs(10);

/// A message's `type`.
#[derive(Deserialize)]
struct Kind {
    #[serde(rename = "type")]
    kind: Option<String>,
}

#[derive(Deserialize)]
struct Heard {
    channel: Channel,
    #[serde(default)]
    is_final: bool,
    /// The speaker paused (`endpointing`): the end of a phrase.
    #[serde(default)]
    speech_final: bool,
    /// `[channel, channels]`.
    #[serde(default)]
    channel_index: Vec<usize>,
    /// Seconds of audio sent before this result began.
    #[serde(default)]
    start: f64,
    #[serde(default)]
    duration: f64,
}

/// What the stream says, in order.
#[derive(Debug, PartialEq)]
pub enum Event {
    /// The handshake is done: audio sent until now was waiting for it.
    Opened,
    /// Speech started (`vad_events`): no words yet.
    SpeechStarted,
    Said(Said),
    /// No new word for `utterance_end_ms` (`UtteranceEnd`).
    UtteranceEnd,
}

/// One stretch of one voice: which channel (0 the others, 1 the microphone), which of the channel's voices
/// (Deepgram's diarization, from 0; `None` when it gave none), its text, whether it is final and ends a phrase, and
/// when its words began and ended in ms of audio sent.
#[derive(Debug, PartialEq)]
pub struct Said {
    pub channel: usize,
    pub voice: Option<u32>,
    pub text: String,
    pub is_final: bool,
    pub speech_final: bool,
    pub start_ms: u64,
    pub end_ms: u64,
}

#[derive(Deserialize)]
struct Channel {
    alternatives: Vec<Alternative>,
}

#[derive(Deserialize)]
struct Alternative {
    transcript: String,
    #[serde(default)]
    words: Vec<Word>,
}

#[derive(Deserialize)]
struct Word {
    word: String,
    /// With smart formatting: capitalized and punctuated.
    punctuated_word: Option<String>,
    start: f64,
    end: f64,
    speaker: Option<u32>,
}

fn ms(seconds: f64) -> u64 {
    (seconds.max(0.0) * 1000.0) as u64
}

/// A result as one `Said` per voice in it, in order: a final result where two of the others speak becomes two.
/// An interim one stays whole (it is replaced soon), with its first voice.
fn split(result: Heard) -> Vec<Said> {
    let channel = result.channel_index.first().copied().unwrap_or(0);
    let Some(best) = result.channel.alternatives.into_iter().next() else {
        return Vec::new();
    };
    let first = best.words.first().and_then(|w| w.speaker);
    if !result.is_final || best.words.iter().all(|w| w.speaker == first) {
        return vec![Said {
            channel,
            voice: first,
            text: best.transcript,
            is_final: result.is_final,
            speech_final: result.speech_final,
            start_ms: ms(best.words.first().map_or(result.start, |w| w.start)),
            end_ms: ms(best
                .words
                .last()
                .map_or(result.start + result.duration, |w| w.end)),
        }];
    }
    let mut said: Vec<Said> = Vec::new();
    for word in best.words {
        let text = word.punctuated_word.unwrap_or(word.word);
        match said.last_mut() {
            Some(last) if last.voice == word.speaker => {
                last.text.push(' ');
                last.text.push_str(&text);
                last.end_ms = ms(word.end);
            }
            _ => said.push(Said {
                channel,
                voice: word.speaker,
                text,
                is_final: true,
                speech_final: result.speech_final,
                start_ms: ms(word.start),
                end_ms: ms(word.end),
            }),
        }
    }
    said
}

/// Streams `audio` until its senders are gone, calling `heard` for each event. Audio sent before the handshake ends
/// waits in `audio`. An interim result is replaced by the next one; a final one stays. On failure, why, and the
/// error's text for the log. `listen`: `Deepgram::listen_url(true)`; `query`: `meeting_query` or `DICTATION_QUERY`.
pub async fn stream(
    listen: &str,
    key: &str,
    query: &str,
    audio: &mut UnboundedReceiver<Vec<i16>>,
    mut heard: impl FnMut(Event) + Send,
) -> Result<(), (Trouble, String)> {
    let mut request = format!("{listen}?{query}")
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
    heard(Event::Opened);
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
            match serde_json::from_str::<Kind>(&text).map(|k| k.kind) {
                Ok(Some(kind)) if kind == "SpeechStarted" => heard(Event::SpeechStarted),
                Ok(Some(kind)) if kind == "UtteranceEnd" => heard(Event::UtteranceEnd),
                // Other messages (metadata…) don't carry text.
                _ => {
                    if let Ok(result) = serde_json::from_str::<Heard>(&text) {
                        split(result)
                            .into_iter()
                            .map(Event::Said)
                            .for_each(&mut heard);
                    }
                }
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

#[cfg(test)]
mod tests {
    use super::*;

    /// Two of the others in one final result are two stretches, each with its voice (RF-44).
    #[test]
    fn splits_a_final_result_by_voice() {
        let result: Heard = serde_json::from_str(
            r#"{"is_final":true,"channel_index":[0,2],"start":4.0,"duration":3.0,"channel":{"alternatives":[{
                "transcript":"Hola. ¿Me oyes? Sí.","words":[
                {"word":"hola","punctuated_word":"Hola.","start":4.1,"end":4.4,"speaker":0},
                {"word":"me","punctuated_word":"¿Me","start":4.6,"end":4.8,"speaker":0},
                {"word":"oyes","punctuated_word":"oyes?","start":4.8,"end":5.2,"speaker":0},
                {"word":"sí","punctuated_word":"Sí.","start":6.0,"end":6.3,"speaker":1}]}]}}"#,
        )
        .unwrap();
        let said = split(result);
        assert_eq!(said.len(), 2);
        assert_eq!(
            (
                said[0].voice,
                said[0].text.as_str(),
                said[0].start_ms,
                said[0].end_ms
            ),
            (Some(0), "Hola. ¿Me oyes?", 4_100, 5_200)
        );
        assert_eq!((said[1].voice, said[1].text.as_str()), (Some(1), "Sí."));
    }
}
