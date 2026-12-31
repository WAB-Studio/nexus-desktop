//! Test plan, flow 5: meetings recording in chunks → cut → recover. Two calls at once (RF-29),
//! each recorded only after its click (RF-27), both answers to a cut recording (RF-28), and one recording per Start.

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use nexus_lib::modules::meetings::detect::{MeetingApp, detect};
use nexus_lib::modules::meetings::manifest;
use nexus_lib::modules::meetings::recorder::CHUNK_SECONDS;
use nexus_lib::modules::meetings::service::{Answer, Meetings, Prompt};
use nexus_lib::modules::meetings::sources::{Mic, Others, Source};
use nexus_lib::modules::meetings::state::MeetingState;
use nexus_lib::ports::PortError;
use nexus_lib::ports::app_probe::{AppSnapshot, ProcessInfo, WindowInfo};
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use uuid::Uuid;

const RATE: u32 = 100;
const BLOCK: usize = 500;
/// Two and a half chunks per channel.
const BLOCKS: usize = 30;

/// What the fake streams share with the test.
#[derive(Default)]
struct Power {
    drained: AtomicUsize,
    off: AtomicBool,
    closed: AtomicUsize,
}

/// Hands out `BLOCKS` blocks per stream: the app's pid as every sample, or -1 for the mic.
/// Then nothing until the power goes off, when the stream ends as the process would.
struct FakeCapture(Arc<Power>);

struct FakeStream {
    sample: i16,
    left: usize,
    drained: bool,
    power: Arc<Power>,
}

impl AudioCapture for FakeCapture {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        let sample = match source {
            AudioSource::Process(pid) => pid as i16,
            AudioSource::System | AudioSource::Tab(_) => 0,
            AudioSource::Microphone(_) => -1,
        };
        Ok(Box::new(FakeStream {
            sample,
            left: BLOCKS,
            drained: false,
            power: self.0.clone(),
        }))
    }
}

impl AudioStream for FakeStream {
    fn sample_rate(&self) -> u32 {
        RATE
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        if self.left > 0 {
            self.left -= 1;
            return Ok(vec![self.sample; BLOCK]);
        }
        // Asked again: the last block is already on disk.
        if !self.drained {
            self.drained = true;
            self.power.drained.fetch_add(1, Ordering::SeqCst);
        }
        if self.power.off.load(Ordering::SeqCst) {
            return Err(PortError::Failed("power off".into()));
        }
        thread::sleep(Duration::from_millis(10));
        Ok(Vec::new())
    }
}

/// Dropped after the channel's chunk writer, so its files are closed by then.
impl Drop for FakeStream {
    fn drop(&mut self) {
        self.power.closed.fetch_add(1, Ordering::SeqCst);
    }
}

fn process(pid: u32, parent: u32, name: &str) -> ProcessInfo {
    ProcessInfo {
        pid,
        parent,
        name: name.into(),
    }
}

/// Zoom and Teams in a call at once; the mic is used by a child of each.
fn two_calls() -> AppSnapshot {
    AppSnapshot {
        processes: vec![
            process(1, 0, "explorer.exe"),
            process(100, 1, "Zoom.exe"),
            process(101, 100, "Zoom.exe"),
            process(200, 1, "ms-teams.exe"),
            process(201, 200, "msedgewebview2.exe"),
        ],
        windows: vec![
            WindowInfo {
                pid: 100,
                title: "Zoom Meeting".into(),
            },
            WindowInfo {
                pid: 200,
                title: "Standup | Microsoft Teams".into(),
            },
        ],
        mic_users: vec![101, 201],
    }
}

/// Every sample of a channel's chunks, checking each chunk is a valid WAV of at most a chunk.
fn channel(dir: &Path, name: &str) -> (usize, Vec<i16>) {
    let mut chunks: Vec<_> = std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.file_name().unwrap().to_str().unwrap().starts_with(name))
        .collect();
    chunks.sort();
    let mut samples = Vec::new();
    for chunk in &chunks {
        let mut reader = hound::WavReader::open(chunk).unwrap();
        assert_eq!(reader.spec().sample_rate, RATE);
        assert!(reader.duration() <= RATE * CHUNK_SECONDS);
        samples.extend(reader.samples::<i16>().map(Result::unwrap));
    }
    (chunks.len(), samples)
}

fn wait_for(counter: &AtomicUsize, streams: usize) {
    let start = Instant::now();
    while counter.load(Ordering::SeqCst) < streams {
        assert!(start.elapsed() < Duration::from_secs(10), "capture stalled");
        thread::sleep(Duration::from_millis(10));
    }
}

fn record_ids(prompts: &[Prompt]) -> Vec<(Uuid, MeetingApp)> {
    prompts
        .iter()
        .map(|p| match p {
            Prompt::Record { id, app, .. } => (*id, *app),
            Prompt::Recover { .. } => panic!("unexpected prompt: {p:?}"),
        })
        .collect()
}

#[test]
fn recording_in_chunks_survives_a_cut() {
    let root = std::env::temp_dir().join(format!("nexus-meetings-{}", Uuid::new_v4()));
    let power = Arc::new(Power::default());
    let capture: Arc<dyn AudioCapture> = Arc::new(FakeCapture(power.clone()));
    let store = crate::common::temp_store();

    // Detected → asking: nothing is recorded before the click.
    let mut meetings = Meetings::new(root.clone(), capture.clone(), store.clone());
    meetings.observe(&detect(&two_calls()));
    let asked = record_ids(&meetings.prompts());
    assert_eq!(
        asked.iter().map(|(_, app)| *app).collect::<Vec<_>>(),
        [MeetingApp::Zoom, MeetingApp::Teams]
    );
    assert!(!root.exists());

    for (id, _) in &asked {
        meetings.answer(*id, Answer::Record).unwrap();
    }
    wait_for(&power.drained, 4);
    assert!(
        meetings
            .sessions()
            .iter()
            .all(|s| matches!(s.state, MeetingState::Recording(_)))
    );

    // The PC shuts down mid-recording: nothing is stopped or finalized, the writers stay open.
    std::mem::forget(meetings);

    let mut meetings = Meetings::new(root.clone(), capture, store);
    let recovered: Vec<Uuid> = meetings
        .prompts()
        .iter()
        .map(|p| match p {
            Prompt::Recover { id, .. } => *id,
            Prompt::Record { .. } => panic!("nothing is live after a restart"),
        })
        .collect();
    assert_eq!(recovered.len(), 2);

    // Each app on its own channel, the mic in both; all chunks valid up to the cut.
    for (id, app) in &asked {
        let dir = root.join(id.to_string());
        let pid = if *app == MeetingApp::Zoom { 100 } else { 200 };
        for (name, sample) in [("app", pid), ("mic", -1)] {
            let (chunks, samples) = channel(&dir, name);
            assert_eq!(chunks, 3);
            assert_eq!(samples, vec![sample; BLOCK * BLOCKS]);
        }
    }

    // The dead process's files close before anything is discarded.
    power.off.store(true, Ordering::SeqCst);
    wait_for(&power.closed, 4);

    let (kept, discarded) = (asked[0].0, asked[1].0);
    meetings.answer(kept, Answer::Keep).unwrap();
    meetings.answer(discarded, Answer::Discard).unwrap();

    assert!(meetings.prompts().is_empty());
    let [session] = meetings.sessions() else {
        panic!("only the kept recording remains");
    };
    assert_eq!(session.id, kept);
    assert!(matches!(session.state, MeetingState::Processing { .. }));
    let dir = root.join(kept.to_string());
    assert!(manifest::read(&dir).unwrap().ended_at_ms.is_some());
    assert!(!root.join(discarded.to_string()).exists());
    assert!(manifest::unfinished(&root).is_empty());

    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn one_start_click_makes_one_recording() {
    let root = std::env::temp_dir().join(format!("nexus-meetings-{}", Uuid::new_v4()));
    let power = Arc::new(Power::default());
    let capture: Arc<dyn AudioCapture> = Arc::new(FakeCapture(power.clone()));
    let mut meetings = Meetings::new(root.clone(), capture, crate::common::temp_store());

    // Two starts 82 ms apart, as one click once sent them (R5-17).
    let first = meetings.start(Others::All, None).unwrap();
    let second = meetings.start(Others::All, None).unwrap();

    assert_eq!(first, second);
    let [session] = meetings.sessions() else {
        panic!("one recording");
    };
    assert!(matches!(session.state, MeetingState::Recording(_)));
    meetings.stop(first).unwrap();
    let _ = std::fs::remove_dir_all(root);
}

/// RF-29 "Record another": a second start on another source is a second recording, and both hear the same mic.
#[test]
fn record_another_shares_the_mic() {
    let root = std::env::temp_dir().join(format!("nexus-meetings-{}", Uuid::new_v4()));
    let power = Arc::new(Power::default());
    let capture: Arc<dyn AudioCapture> = Arc::new(FakeCapture(power.clone()));
    let mut meetings = Meetings::new(root.clone(), capture, crate::common::temp_store());
    let mic = Some(Mic {
        id: None,
        name: "Default".into(),
    });
    let program = Others::Program(Source {
        process_id: 300,
        name: "zoom".into(),
        title: "Zoom".into(),
        window: String::new(),
        playing: true,
    });

    let first = meetings.start(Others::All, mic.clone()).unwrap();
    let second = meetings.start(program, mic).unwrap();

    assert_ne!(first, second);
    wait_for(&power.drained, 4);
    for id in [first, second] {
        let (_, samples) = channel(&root.join(id.to_string()), "mic");
        assert_eq!(samples, vec![-1; BLOCK * BLOCKS]);
        meetings.stop(id).unwrap();
    }
    let _ = std::fs::remove_dir_all(root);
}

/// RF-27: a question nobody answers goes by itself after 30 s (ten 3 s ticks) as "Not now", whatever the prompt
/// window does, and the call isn't asked about again while it goes on.
#[test]
fn an_unanswered_question_goes_as_not_now() {
    let root = std::env::temp_dir().join(format!("nexus-meetings-{}", Uuid::new_v4()));
    let capture: Arc<dyn AudioCapture> = Arc::new(FakeCapture(Arc::new(Power::default())));
    let mut meetings = Meetings::new(root.clone(), capture, crate::common::temp_store());
    let calls = detect(&two_calls());
    meetings.observe(&calls);
    for _ in 0..9 {
        meetings.observe(&calls);
    }
    assert_eq!(record_ids(&meetings.prompts()).len(), 2, "asks for 30 s");
    meetings.observe(&calls);
    assert!(meetings.prompts().is_empty());
    meetings.observe(&calls);
    assert!(meetings.prompts().is_empty(), "not asked again");
    assert!(!root.exists());
}
