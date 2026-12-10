//! Deepgram's live captions in test mode (RF-30): the fakes' socket answers a websocket upgrade to
//! `/deepgram/v1/listen` itself, with a fixed caption, and hands every other connection on to axum (whose
//! websockets need a dependency the app doesn't otherwise have).

use std::net::SocketAddr;
use std::sync::Arc;

use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use tokio_tungstenite::tungstenite::Message;

use super::{Fakes, now_ms};

/// The start of the upgrade request Nexus's live captions send.
const UPGRADE: &[u8] = b"GET /deepgram/v1/listen";
/// The caption is final every this many audio frames (100 ms each); before that it grows as interim results.
const EVERY: usize = 10;
const CAPTION: &str = "This is the fake Deepgram live caption.";

/// The fakes' socket, as axum takes it.
pub struct Listener {
    addr: SocketAddr,
    http: UnboundedReceiver<(TcpStream, SocketAddr)>,
}

impl Listener {
    /// Accepts until the server it feeds is gone.
    pub fn new(listener: TcpListener, fakes: Arc<Fakes>) -> std::io::Result<Self> {
        let addr = listener.local_addr()?;
        let (http, rx) = unbounded_channel();
        tauri::async_runtime::spawn(async move {
            loop {
                let accepted = tokio::select! {
                    accepted = listener.accept() => accepted,
                    () = http.closed() => return,
                };
                let Ok((stream, peer)) = accepted else {
                    continue;
                };
                let (http, fakes) = (http.clone(), fakes.clone());
                tauri::async_runtime::spawn(async move {
                    if is_live(&stream).await {
                        live(stream, &fakes).await;
                    } else {
                        let _ = http.send((stream, peer));
                    }
                });
            }
        });
        Ok(Self { addr, http: rx })
    }
}

impl axum::serve::Listener for Listener {
    type Io = TcpStream;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        match self.http.recv().await {
            Some(next) => next,
            None => std::future::pending().await,
        }
    }

    fn local_addr(&self) -> std::io::Result<Self::Addr> {
        Ok(self.addr)
    }
}

/// A request's first line comes in its first packet.
async fn is_live(stream: &TcpStream) -> bool {
    let mut start = [0; UPGRADE.len()];
    matches!(stream.peek(&mut start).await, Ok(n) if n == start.len()) && start == UPGRADE
}

/// Answers like Deepgram: interim results that grow into the caption, then a final one, until the client says
/// `CloseStream`. Taken down by the scenario (`offline`), it drops the connection like an unreachable server.
async fn live(stream: TcpStream, fakes: &Fakes) {
    if fakes.0.lock().unwrap().down.contains("deepgram") {
        return;
    }
    let Ok(socket) = tokio_tungstenite::accept_async(stream).await else {
        return;
    };
    let (mut sink, mut incoming) = socket.split();
    let words: Vec<&str> = CAPTION.split(' ').collect();
    let (mut frames, mut bytes) = (0, 0);
    while let Some(Ok(message)) = incoming.next().await {
        let Message::Binary(audio) = message else {
            // A `KeepAlive` goes on; `CloseStream` ends it, as Deepgram does.
            let close = match &message {
                Message::Text(text) => text.contains("CloseStream"),
                other => matches!(other, Message::Close(_)),
            };
            if close {
                break;
            }
            continue;
        };
        frames += 1;
        bytes += audio.len();
        let is_final = frames % EVERY == 0;
        let shown = if is_final {
            words.len()
        } else {
            (frames % EVERY).min(words.len())
        };
        // Each caption on one channel, the others' and then mine in turn, as multichannel answers (RF-44).
        let cycle = (frames - 1) / EVERY;
        let result = json!({
            "type": "Results",
            "is_final": is_final,
            "channel_index": [cycle % 2, 2],
            "start": (cycle * EVERY) as f64 / 10.0,
            "channel": { "alternatives": [{ "transcript": words[..shown].join(" ") }] }
        });
        if sink
            .send(Message::Text(result.to_string().into()))
            .await
            .is_err()
        {
            break;
        }
    }
    let _ = sink.send(Message::Close(None)).await;
    fakes.record(
        "deepgram",
        json!({ "live": true, "audioBytes": bytes, "atMs": now_ms() }),
    );
}
