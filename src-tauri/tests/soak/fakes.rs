//! The soak's fakes: a working day in front of TimeLog, a microphone and a meeting app on the simulated clock, and
//! local Supabase Realtime and Deepgram live servers that count their sockets.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant, SystemTime};

use futures_util::{SinkExt, StreamExt};
use nexus_lib::ports::activity::{
    AddressBar, AddressBarReader, BrowserHistory, ForegroundWatcher, ForegroundWindow,
};
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use nexus_lib::ports::{Notification, Notifier, PortError};
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::broadcast;
use tokio_tungstenite::tungstenite::Message;

/// The simulated day: 8 hours from 08:00 run `speed` times faster than the wall clock.
pub struct SimClock {
    real: Instant,
    start: SystemTime,
    pub speed: u32,
}

impl SimClock {
    pub fn new(speed: u32) -> Self {
        Self {
            real: Instant::now(),
            start: SystemTime::now(),
            speed,
        }
    }

    pub fn now(&self) -> SystemTime {
        self.start + self.real.elapsed() * self.speed
    }

    /// Simulated minutes since 08:00.
    pub fn minute(&self) -> u64 {
        (self.real.elapsed() * self.speed).as_secs() / 60
    }

    /// The wall time `simulated` takes.
    pub fn real(&self, simulated: Duration) -> Duration {
        simulated / self.speed
    }

    /// Sleeps until simulated minute `minute`.
    pub fn until(&self, minute: u64) {
        let at = self.real(Duration::from_secs(minute * 60));
        std::thread::sleep(at.saturating_sub(self.real.elapsed()));
    }
}

/// The lunch hour is away time; otherwise the person switches between an editor, two browsers and Slack every few
/// minutes, on a different page each time.
pub struct Desk(pub Arc<SimClock>);

const LUNCH: std::ops::Range<u64> = 240..300;
const APPS: [(&str, &str); 4] = [
    ("Code.exe", "soak.rs - nexus-desktop - Visual Studio Code"),
    ("chrome.exe", "Pull request {n} - GitHub - Google Chrome"),
    ("slack.exe", "general (Channel) - WAB - Slack"),
    ("msedge.exe", "Budget {n} - HomeFund - Microsoft Edge"),
];

impl Desk {
    fn turn(&self) -> u64 {
        self.0.minute() / 3
    }
}

impl ForegroundWatcher for Desk {
    fn foreground(&self) -> Result<Option<ForegroundWindow>, PortError> {
        let turn = self.turn();
        let (app, title) = APPS[turn as usize % APPS.len()];
        Ok(Some(ForegroundWindow {
            handle: 1,
            app: app.into(),
            title: title.replace("{n}", &turn.to_string()),
        }))
    }

    fn idle(&self) -> Result<Duration, PortError> {
        let minute = self.0.minute();
        Ok(match LUNCH.contains(&minute) {
            true => Duration::from_secs((minute - LUNCH.start + 4) * 60),
            false => Duration::from_secs(2),
        })
    }
}

impl AddressBarReader for Desk {
    fn read(&self, _: &ForegroundWindow) -> Result<Option<AddressBar>, PortError> {
        Ok(Some(AddressBar {
            text: format!("github.com/WAB-Studio/nexus-desktop/pull/{}", self.turn()),
            editing: false,
            private: false,
        }))
    }
}

impl BrowserHistory for Desk {
    fn find(&self, _: &str, _: SystemTime) -> Option<String> {
        None
    }
}

/// Two tones at 16 kHz, delivered `speed` times faster than real time, as the recorder reads a device.
pub struct PacedCapture(pub u32);

struct Tone {
    hz: f32,
    at: u64,
    speed: u32,
}

impl AudioCapture for PacedCapture {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        let hz = match source {
            AudioSource::Microphone(_) => 220.0,
            _ => 440.0,
        };
        Ok(Box::new(Tone {
            hz,
            at: 0,
            speed: self.0,
        }))
    }
}

impl AudioStream for Tone {
    fn sample_rate(&self) -> u32 {
        16_000
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        std::thread::sleep(Duration::from_millis(50));
        let count = 800 * u64::from(self.speed);
        let samples = (self.at..self.at + count)
            .map(|n| {
                let t = n as f32 / 16_000.0;
                ((t * self.hz * std::f32::consts::TAU).sin() * 8_000.0) as i16
            })
            .collect();
        self.at += count;
        Ok(samples)
    }
}

/// Counts what reaches the person.
#[derive(Default)]
pub struct CountingNotifier(pub AtomicUsize);

impl Notifier for CountingNotifier {
    fn notify(&self, _: Notification) -> Result<(), PortError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

/// How many sockets a fake server holds now, at most, and in all.
#[derive(Default)]
pub struct Sockets {
    pub open: AtomicUsize,
    pub most: AtomicUsize,
    pub total: AtomicUsize,
    /// Realtime: channel joins. Deepgram: audio messages.
    pub messages: AtomicUsize,
}

impl Sockets {
    fn opened(&self) {
        let open = self.open.fetch_add(1, Ordering::SeqCst) + 1;
        self.most.fetch_max(open, Ordering::SeqCst);
        self.total.fetch_add(1, Ordering::SeqCst);
    }
}

/// What the scenario tells the Realtime server: a new Inbox delivery, or drop every socket (a network change).
#[derive(Clone, Copy, Debug)]
pub enum Push {
    Insert(u64),
    Drop,
}

/// Supabase Realtime's Phoenix channel, as much as Nexus uses: join, heartbeat, inserts.
pub async fn realtime(sockets: Arc<Sockets>, pushes: broadcast::Sender<Push>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            let (sockets, mut pushes) = (sockets.clone(), pushes.subscribe());
            tokio::spawn(async move {
                let Ok(mut ws) = tokio_tungstenite::accept_async(tcp).await else {
                    return;
                };
                sockets.opened();
                loop {
                    tokio::select! {
                        push = pushes.recv() => match push {
                            Ok(Push::Insert(n)) => {
                                let insert = json!({
                                    "topic": "realtime:nexus", "event": "postgres_changes",
                                    "payload": { "data": { "type": "INSERT", "record": {
                                        "id": uuid::Uuid::new_v4(),
                                        "raw_text": format!("Compra por $41.000 en RAPPI ({n})"),
                                        "proposed_description": "Rappi",
                                    }}},
                                });
                                if ws.send(Message::text(insert.to_string())).await.is_err() { break; }
                            }
                            Ok(Push::Drop) | Err(_) => break,
                        },
                        message = ws.next() => {
                            let Some(Ok(Message::Text(text))) = message else { break };
                            let message: Value = serde_json::from_str(&text).unwrap_or_default();
                            if message["event"] == "phx_join" {
                                sockets.messages.fetch_add(1, Ordering::SeqCst);
                            }
                            if message["event"] == "phx_join" || message["event"] == "heartbeat" {
                                let reply = json!({
                                    "topic": message["topic"], "event": "phx_reply",
                                    "payload": { "status": "ok", "response": {} },
                                    "ref": message["ref"], "join_ref": message["join_ref"],
                                });
                                if ws.send(Message::text(reply.to_string())).await.is_err() { break; }
                            }
                        }
                    }
                }
                sockets.open.fetch_sub(1, Ordering::SeqCst);
            });
        }
    });
    url
}

/// Deepgram's live endpoint: an interim result every 20 audio messages, a final one every 100, and on
/// `CloseStream` what it holds, but no close.
pub async fn deepgram(sockets: Arc<Sockets>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/v1/listen", listener.local_addr().unwrap());
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            let sockets = sockets.clone();
            tokio::spawn(async move {
                let Ok(mut ws) = tokio_tungstenite::accept_async(tcp).await else {
                    return;
                };
                sockets.opened();
                let result = |final_: bool| {
                    let heard = json!({ "channel": { "alternatives": [{ "transcript": "we ship on friday" }] },
                                        "is_final": final_ });
                    Message::text(heard.to_string())
                };
                while let Some(Ok(message)) = ws.next().await {
                    match message {
                        Message::Binary(_) => {
                            let n = sockets.messages.fetch_add(1, Ordering::SeqCst) + 1;
                            if n.is_multiple_of(20)
                                && ws.send(result(n.is_multiple_of(100))).await.is_err()
                            {
                                break;
                            }
                        }
                        // Its last result, and then nothing: a connection that died as the meeting ended
                        // (the PC went to sleep, the Wi-Fi changed) never closes either.
                        Message::Text(text) if text.contains("CloseStream") => {
                            let _ = ws.send(result(true)).await;
                        }
                        _ => {}
                    }
                }
                sockets.open.fetch_sub(1, Ordering::SeqCst);
            });
        }
    });
    url
}
