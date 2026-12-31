//! RF-75: where the Nexus Chrome extension (`extension/chrome/`) sends a tab's audio: a WebSocket on
//! `ws://127.0.0.1:47616`, taken only from the extension's own origin (fixed by the `key` in its manifest) with a
//! loopback `Host`, so no web page reaches it. The first message is the tab's `{"title", "url"}`; Nexus answers
//! `recording` once its meeting started, and each message after that is 16 kHz mono 16-bit little-endian samples. One connection is one recording: it starts the meeting (with the
//! microphone last chosen), its end stops it, and the recording stopping or switching away from the tab ends it.

use std::net::Ipv4Addr;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tauri::{AppHandle, Manager};
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;

use super::defaults;
use super::detect::MeetingApp;
use super::runtime::{self, MeetingsState, Root, lock};
use super::sources::{Others, Tab};
use super::state::MeetingState;
use super::tabs::{TabFeed, Tabs};
use crate::ports::audio::AudioSource;

pub const PORT: u16 = 47616;
/// The extension's id comes from the public key in its manifest: the same on every PC and Chrome profile.
pub const EXTENSION_ORIGIN: &str = "chrome-extension://pdldbplkloodihpoalhloefliooknpbm";
/// How often a connection checks whether its recording still reads the tab.
const CHECK: Duration = Duration::from_millis(500);
/// A port another program holds is tried again this often.
const RETRY: Duration = Duration::from_secs(60);

/// Only the extension, on a loopback address: a web page can't send another origin.
pub fn allowed(host: Option<&str>, origin: Option<&str>) -> bool {
    let loopback =
        host.is_some_and(|h| h == format!("127.0.0.1:{PORT}") || h == format!("localhost:{PORT}"));
    loopback && origin == Some(EXTENSION_ORIGIN)
}

/// Serves for the app's life, trying again while another program holds the port.
pub async fn serve(app: AppHandle) {
    loop {
        match TcpListener::bind((Ipv4Addr::LOCALHOST, PORT)).await {
            Ok(listener) => {
                while let Ok((stream, _)) = listener.accept().await {
                    tauri::async_runtime::spawn(connection(app.clone(), stream));
                }
                log::warn!("the Chrome extension's port stopped accepting");
            }
            Err(e) => log::warn!("the Chrome extension's port {PORT} not served: {e}"),
        }
        tokio::time::sleep(RETRY).await;
    }
}

#[derive(Deserialize)]
struct Hello {
    title: String,
    url: String,
}

async fn connection(app: AppHandle, stream: TcpStream) {
    let check = |request: &Request, response: Response| {
        let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok());
        if allowed(header("host"), header("origin")) {
            return Ok(response);
        }
        let mut refused = ErrorResponse::new(None);
        *refused.status_mut() = StatusCode::FORBIDDEN;
        Err(refused)
    };
    let Ok(mut socket) = tokio_tungstenite::accept_hdr_async(stream, check).await else {
        return;
    };
    let hello = match socket.next().await {
        Some(Ok(Message::Text(text))) => serde_json::from_str::<Hello>(text.as_str()).ok(),
        _ => None,
    };
    let Some(hello) = hello else {
        return;
    };
    let (tab, feed) = match start(&app, hello) {
        Ok(started) => started,
        Err(e) => {
            log::warn!("a Chrome tab not recorded: {e}");
            let _ = socket.close(None).await;
            return;
        }
    };
    // The extension sends samples, and shows the tab recording, only once told.
    if socket.send(Message::text("recording")).await.is_err() {
        stop(&app, tab);
        return;
    }
    let mut every = tokio::time::interval(CHECK);
    loop {
        tokio::select! {
            message = socket.next() => match message {
                Some(Ok(Message::Binary(bytes))) => feed.push(&samples(&bytes)),
                Some(Ok(_)) => {}
                // The extension stopped: its icon clicked again, or the tab closed.
                _ => break,
            },
            _ = every.tick() => if feed.released() {
                // A closing socket that fails is already gone.
                let _ = socket.close(None).await;
                break;
            }
        }
    }
    stop(&app, tab);
    drop(feed);
}

/// The tab's meeting, from its title and site; RF-64 and the Meetings module being on, as any Start.
fn start(app: &AppHandle, hello: Hello) -> Result<(u64, TabFeed), String> {
    if !runtime::enabled(app) {
        return Err("Meetings is off".into());
    }
    if !crate::settings::consented(app) {
        return Err("privacy policy not accepted".into());
    }
    let (id, feed) = app.state::<std::sync::Arc<Tabs>>().connect();
    let others = Others::Tab(Tab {
        id,
        name: hello.title,
        app: MeetingApp::of_site(&hello.url),
    });
    let mic = defaults::load(&app.state::<Root>().0).mic();
    let meeting = lock(&app.state::<MeetingsState>())
        .start(others, mic)
        .map_err(|e| e.to_string())?;
    log::info!("meeting {meeting}: recording a Chrome tab");
    runtime::log_refresh(app);
    Ok((id, feed))
}

/// The meeting still hearing the tab stops with it; one that switched to another source goes on.
fn stop(app: &AppHandle, tab: u64) {
    {
        let state = app.state::<MeetingsState>();
        let mut meetings = lock(&state);
        let hearing = meetings.sessions().iter().find_map(|s| match &s.state {
            MeetingState::Recording(r) if r.others.source() == AudioSource::Tab(tab) => Some(s.id),
            _ => None,
        });
        let Some(id) = hearing else {
            return;
        };
        if let Err(e) = meetings.stop(id) {
            log::warn!("meeting {id}: not stopped with its tab: {e}");
        }
    }
    runtime::log_refresh(app);
}

fn samples(bytes: &[u8]) -> Vec<i16> {
    let (pairs, _) = bytes.as_chunks::<2>();
    pairs.iter().map(|&pair| i16::from_le_bytes(pair)).collect()
}
