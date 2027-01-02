//! The day's work besides TimeLog: Inbox deliveries over Realtime, three dictations and one meeting. Each returns
//! its leak checks as `(what was seen, passed)`.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use nexus_lib::adapters::deepgram::live::{Event, meeting_query, stream};
use nexus_lib::adapters::supabase::realtime::{self, Frame};
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::adapters::whisper::WhisperStt;
use nexus_lib::core::held_notifier::HeldNotifier;
use nexus_lib::modules::homefund::inbox::{self, Delivery};
use nexus_lib::modules::meetings::live;
use nexus_lib::modules::meetings::recorder::Recording;
use nexus_lib::modules::meetings::sources::{Mic, Others};
use nexus_lib::ports::audio::AudioCapture;
use nexus_lib::ports::{Notifier, SecretStore};
use tauri::async_runtime::{JoinHandle, block_on, spawn};
use tokio::sync::broadcast;

use super::common::FakeSecrets;
use super::fakes::{self, CountingNotifier, PacedCapture, Push, SimClock, Sockets};
use super::probe;
use super::{DAY, SAMPLE_EVERY};

pub const DICTATIONS: [u64; 3] = [25, 215, 335];
pub const MEETING: (u64, u64) = (95, 155);
const INSERT_EVERY: u64 = 12;
const DROP_EVERY: u64 = 90;
/// `WhisperStt` lets the model go 60 s (wall clock) after its last use...
const WHISPER_IDLE: Duration = Duration::from_secs(60);
/// ...and the release is awaited up to this much longer. A fixed wait failed when a slow runner took over 100 s to
/// transcribe; a model never released still fails once this runs out.
const RELEASE_GRACE: Duration = Duration::from_secs(60);
/// Loading the model must add more than this to the private bytes, and releasing it leave less than `RELEASED`.
const LOADED: f64 = 50.0;
const RELEASED: f64 = 25.0;
const MB: f64 = 1024.0 * 1024.0;

pub type Checks = Vec<(String, bool)>;

pub struct Inbox {
    sockets: Arc<Sockets>,
    listening: JoinHandle<()>,
    pushes: thread::JoinHandle<(usize, usize)>,
    received: Arc<AtomicUsize>,
}

/// Signed in (a session that doesn't expire today), listening as `homefund::runtime` does: each insert becomes a
/// notification through the meeting-aware notifier.
pub async fn inbox_over_realtime(clock: Arc<SimClock>, held: Arc<HeldNotifier>) -> Inbox {
    let (sockets, (pusher, _)) = (Arc::new(Sockets::default()), broadcast::channel(16));
    let url = fakes::realtime(sockets.clone(), pusher.clone()).await;
    let secrets = FakeSecrets::default();
    let session = serde_json::json!({ "access_token": "soak", "refresh_token": "soak", "expires_at": 4_000_000_000u64 });
    secrets
        .set("supabase.session", &session.to_string())
        .unwrap();
    let config = SupabaseConfig {
        url,
        publishable_key: "sb_publishable_soak".into(),
    };
    let auth = SupabaseAuth::new(config, Arc::new(secrets));
    let received = Arc::new(AtomicUsize::new(0));
    let listening = spawn({
        let received = received.clone();
        async move {
            realtime::listen(&auth, &inbox::SUBSCRIPTION, move |frame| {
                if let Frame::Inserted(record) = frame {
                    let delivery = Delivery::from_record(&record).expect("a delivery");
                    received.fetch_add(1, Ordering::SeqCst);
                    held.notify(delivery.notification()).unwrap();
                }
            })
            .await
        }
    });
    let pushes = thread::spawn(move || {
        let (mut inserts, mut drops) = (0, 0);
        for minute in 1..DAY {
            if minute.is_multiple_of(INSERT_EVERY) || minute.is_multiple_of(DROP_EVERY) {
                clock.until(minute);
            }
            if minute.is_multiple_of(INSERT_EVERY) {
                inserts += 1;
                let _ = pusher.send(Push::Insert(minute));
            }
            if minute.is_multiple_of(DROP_EVERY) {
                drops += 1;
                let _ = pusher.send(Push::Drop);
            }
        }
        (inserts, drops)
    });
    Inbox {
        sockets,
        listening,
        pushes,
        received,
    }
}

impl Inbox {
    pub fn finish(self, shown: &CountingNotifier, held: &HeldNotifier) -> Checks {
        let (inserts, drops) = self.pushes.join().unwrap();
        self.listening.abort();
        let count = |n: &AtomicUsize| n.load(Ordering::SeqCst);
        let (total, most, joins) = (
            count(&self.sockets.total),
            count(&self.sockets.most),
            count(&self.sockets.messages),
        );
        let (received, shown) = (count(&self.received), count(&shown.0));
        vec![
            (
                format!("Realtime: {total} sockets for {drops} drops, at most {most} open at once"),
                most == 1 && total <= drops + 1,
            ),
            (
                format!("Realtime: {joins} channel joins, one per socket"),
                joins == total,
            ),
            (
                format!(
                    "Inbox: {received} of {inserts} deliveries arrived (a drop may lose one), {shown} notified, none held"
                ),
                received + drops >= inserts && shown == received && !held.holding(),
            ),
        ]
    }
}

/// One dictation's private memory (MB): before it, with the model loaded, and once released (or the wait ran out).
pub struct WhisperRun {
    minute: u64,
    text: String,
    before: f64,
    loaded: f64,
    after: f64,
}

/// Three dictations as the bar makes them: the model loads while the key is held, then the phrase is transcribed
/// in Spanish or English. The engine lives all day, as the app's does. `busy` is set from the key press until the
/// model is released. `None` without a model.
pub fn dictate(clock: &SimClock, busy: &AtomicBool) -> Option<Vec<WhisperRun>> {
    let model = PathBuf::from(std::env::var_os("NEXUS_SOAK_WHISPER")?);
    let stt = Arc::new(WhisperStt::new(model.clone()));
    let private = || probe::memory().1 as f64 / MB;
    let mut runs = Vec::new();
    for minute in DICTATIONS {
        clock.until(minute);
        let before = private();
        busy.store(true, Ordering::SeqCst);
        let preparing = thread::spawn({
            let (stt, model) = (stt.clone(), model.clone());
            move || stt.prepare_with(&model)
        });
        thread::sleep(Duration::from_secs(3));
        preparing.join().unwrap().unwrap();
        let heard = stt.transcribe_with(&model, &phrase(), &["es", "en"]);
        let (text, _) = heard.unwrap();
        let loaded = private();
        let deadline = Instant::now() + WHISPER_IDLE + RELEASE_GRACE;
        let mut after = private();
        while after - before >= RELEASED && Instant::now() < deadline {
            thread::sleep(Duration::from_secs(1));
            after = private();
        }
        busy.store(false, Ordering::SeqCst);
        runs.push(WhisperRun {
            minute,
            text,
            before,
            loaded,
            after,
        });
    }
    Some(runs)
}

/// Three seconds of a rising tone at 16 kHz.
fn phrase() -> Vec<f32> {
    (0..48_000)
        .map(|n| {
            let t = n as f32 / 16_000.0;
            (t * (200.0 + 100.0 * t) * std::f32::consts::TAU).sin() * 0.3
        })
        .collect()
}

/// Each dictation loaded the model, and once released the memory is back where it was before it.
pub fn whisper_checks(runs: Option<Vec<WhisperRun>>) -> Checks {
    let Some(runs) = runs else {
        return vec![(
            "Whisper: not run (NEXUS_SOAK_WHISPER not set)".into(),
            false,
        )];
    };
    runs.iter()
        .map(|r| {
            (
                format!(
                    "Whisper at +{} min (heard {:?}): private {:.0} MB before, {:.0} MB loaded, {:.0} MB after its idle time",
                    r.minute,
                    r.text.chars().take(30).collect::<String>(),
                    r.before,
                    r.loaded,
                    r.after
                ),
                r.loaded - r.before > LOADED && r.after - r.before < RELEASED,
            )
        })
        .collect()
}

/// An hour-long meeting: both channels written in chunks and mixed into live captions on a fake Deepgram, with
/// notifications held meanwhile (RF-37).
pub fn record_a_meeting(clock: &SimClock, dir: PathBuf, held: &HeldNotifier) -> Checks {
    let sockets = Arc::new(Sockets::default());
    let url = block_on(fakes::deepgram(sockets.clone()));
    let dir = dir.join("meeting");
    std::fs::create_dir_all(&dir).unwrap();
    clock.until(MEETING.0);
    held.set_recording(true).unwrap();
    let (tap, mut audio) = live::tap();
    let heard = Arc::new(AtomicUsize::new(0));
    let captions = spawn({
        let heard = heard.clone();
        async move {
            let ended = stream(
                &url,
                "soak-key",
                &meeting_query(None),
                &mut audio,
                |event| {
                    if matches!(event, Event::Said(_)) {
                        heard.fetch_add(1, Ordering::SeqCst);
                    }
                },
            )
            .await;
            // As `captions::start`: the recording goes on after a failure.
            if ended.is_err() {
                while audio.recv().await.is_some() {}
            }
            ended.map_err(|(_, e)| e)
        }
    });
    let capture: Arc<dyn AudioCapture> = Arc::new(PacedCapture(clock.speed));
    let mic = Mic {
        id: None,
        name: "Microphone".into(),
    };
    let recording = Recording::start(
        dir.clone(),
        &capture,
        Others::All,
        Some(mic),
        Some(tap),
        None,
    );
    clock.until(MEETING.1);
    recording.stop();
    held.set_recording(false).unwrap();
    let ended = block_on(async { tokio::time::timeout(Duration::from_secs(30), captions).await });
    let wav: u64 = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|entry| entry.ok()?.metadata().ok())
        .map(|m| m.len())
        .sum();
    let _ = std::fs::remove_dir_all(&dir);
    thread::sleep(Duration::from_secs(1));
    let count = |n: &AtomicUsize| n.load(Ordering::SeqCst);
    let (total, open) = (count(&sockets.total), count(&sockets.open));
    vec![
        (
            format!(
                "Meeting: {:.0} MB of WAV for {} min, {} captions heard",
                wav as f64 / MB,
                MEETING.1 - MEETING.0,
                count(&heard)
            ),
            wav > 0 && count(&heard) > 0,
        ),
        (
            format!("Live captions ended with the recording, within 30 s: {ended:?}"),
            matches!(ended, Ok(Ok(_))),
        ),
        (
            format!("Deepgram: {total} socket, {open} still open after the meeting"),
            total == 1 && open == 0,
        ),
    ]
}

/// What heavy work the sample at `minute` overlaps, for the report's "going on" column.
pub fn going_on(minute: u64, whisper: &AtomicBool) -> String {
    let mut going_on = Vec::new();
    if (MEETING.0..MEETING.1 + SAMPLE_EVERY).contains(&minute) {
        going_on.push("meeting");
    }
    if whisper.load(Ordering::SeqCst) {
        going_on.push("whisper");
    }
    going_on.join(", ")
}
