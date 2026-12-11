//! The PC suspended mid-meeting (RF-28): both channels freeze for over 30 s, the mic is gone when it wakes and comes
//! back a second later. The sleep is left out of the audio and kept as a pause at its wall-clock time; the mic's
//! absence is silence, so both channels stay on one clock; no sample is lost, repeated or out of order.

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI16, Ordering};
use std::thread;
use std::time::Duration;

use hound::WavReader;
use nexus_lib::modules::meetings::detect::MeetingApp;
use nexus_lib::modules::meetings::manifest::{self, Manifest};
use nexus_lib::modules::meetings::recorder::{Channel, Recording};
use nexus_lib::modules::meetings::sources::{Mic, Others};
use nexus_lib::ports::PortError;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use uuid::Uuid;

const RATE: u32 = 100;
/// 50 ms at `RATE`, handed out every 50 ms like a real device.
const BLOCK: usize = 5;
const ASLEEP: Duration = Duration::from_secs(32);

#[derive(Default)]
struct Pc {
    asleep: AtomicBool,
    /// The mic's device is gone: it doesn't come back from the sleep.
    mic_gone: AtomicBool,
    /// Each channel's next sample: counts on across a reopened device.
    next: [AtomicI16; 2],
}

struct FakeCapture(Arc<Pc>);

struct FakeStream {
    pc: Arc<Pc>,
    channel: usize,
}

impl AudioCapture for FakeCapture {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        let channel = usize::from(matches!(source, AudioSource::Microphone(_)));
        Ok(Box::new(FakeStream {
            pc: self.0.clone(),
            channel,
        }))
    }
}

impl AudioStream for FakeStream {
    fn sample_rate(&self) -> u32 {
        RATE
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        thread::sleep(Duration::from_millis(50));
        let mut slept = false;
        while self.pc.asleep.load(Ordering::SeqCst) {
            slept = true;
            thread::sleep(Duration::from_millis(20));
        }
        if self.channel == 1 && slept {
            self.pc.mic_gone.store(true, Ordering::SeqCst);
        }
        if self.channel == 1 && self.pc.mic_gone.load(Ordering::SeqCst) {
            return Err(PortError::Failed("device unplugged".into()));
        }
        let next = &self.pc.next[self.channel];
        Ok((0..BLOCK)
            .map(|_| next.fetch_add(1, Ordering::SeqCst))
            .collect())
    }
}

/// The channel's chunks joined, in order.
fn joined(dir: &Path, name: &str) -> (usize, Vec<i16>) {
    let mut chunks: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|n| n.starts_with(&format!("{name}-")) && n.ends_with(".wav"))
        .collect();
    chunks.sort();
    let samples = chunks
        .iter()
        .flat_map(|c| {
            let reader = WavReader::open(dir.join(c)).unwrap();
            reader
                .into_samples::<i16>()
                .map(Result::unwrap)
                .collect::<Vec<_>>()
        })
        .collect();
    (chunks.len(), samples)
}

/// Every sample heard is there once, in order; returns how much silence was written.
fn all_heard_in_order(samples: &[i16]) -> usize {
    let heard: Vec<i16> = samples.iter().copied().filter(|&s| s != 0).collect();
    assert_eq!(heard, (1..=heard.len() as i16).collect::<Vec<_>>());
    samples.len() - heard.len()
}

#[test]
fn a_sleep_and_a_lost_mic_keep_both_channels_on_the_meetings_clock() {
    let dir = std::env::temp_dir().join(format!("nexus-sleep-{}", Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let started = manifest::now_ms();
    let m = Manifest {
        id: Uuid::new_v4(),
        app: MeetingApp::Teams,
        title: "Teams sync".into(),
        process_id: 1,
        started_at_ms: started,
        ended_at_ms: None,
        server: None,
        language: None,
        paused_ms: 0,
        pauses: Vec::new(),
        test: false,
    };
    manifest::write(&dir, &m).unwrap();
    let pc = Arc::new(Pc::default());
    for next in &pc.next {
        next.store(1, Ordering::SeqCst);
    }
    let capture: Arc<dyn AudioCapture> = Arc::new(FakeCapture(pc.clone()));
    let mic = Mic {
        id: None,
        name: "Headset".into(),
    };
    let recording = Recording::start(dir.clone(), &capture, Others::All, Some(mic), None, None);

    thread::sleep(Duration::from_secs(2));
    let slept_at = manifest::now_ms();
    pc.asleep.store(true, Ordering::SeqCst);
    thread::sleep(ASLEEP);
    pc.asleep.store(false, Ordering::SeqCst);
    // The headset reconnects a second after the PC wakes.
    thread::sleep(Duration::from_secs(1));
    assert!(pc.mic_gone.load(Ordering::SeqCst));
    pc.mic_gone.store(false, Ordering::SeqCst);
    let reopened = recording.switch(Channel::Mic, Some(AudioSource::Microphone(None)));
    reopened
        .recv_timeout(Duration::from_secs(5))
        .unwrap()
        .unwrap();
    thread::sleep(Duration::from_secs(2));
    let dir = recording.stop();

    // The sleep is a pause where it happened, so lines after it are placed on the wall clock (RF-29).
    let kept = manifest::read(&dir).unwrap();
    let [pause] = kept.pauses[..] else {
        panic!("one pause: {:?}", kept.pauses);
    };
    assert!(pause.ms >= ASLEEP.as_millis() as u64 - 1_000, "{pause:?}");
    assert!(
        pause.at_ms.abs_diff(slept_at) < 1_000,
        "{pause:?} slept at {slept_at}"
    );
    assert_eq!(kept.paused_ms, pause.ms);
    assert_eq!(manifest::wall_offset(&kept, 3_000), 3_000 + pause.ms);

    let (_, app) = joined(&dir, "app");
    let (mic_chunks, mic) = joined(&dir, "mic");
    // The sleep wrote no silence (3200 samples); the second without a mic did. Some silence is a slow timer's
    // drift, written to keep the clock.
    assert!(all_heard_in_order(&app) < 200, "silence for the sleep");
    let gap = all_heard_in_order(&mic);
    assert!(
        (50..=400).contains(&gap),
        "{gap} samples of silence for the lost mic"
    );
    assert!(mic_chunks >= 2, "the lost mic's chunk was closed");
    // ~5 s recorded on each; within half a second of each other.
    assert!((400..=800).contains(&app.len()), "{}", app.len());
    assert!(
        app.len().abs_diff(mic.len()) <= 60,
        "app {} mic {}",
        app.len(),
        mic.len()
    );

    fs::remove_dir_all(dir).unwrap();
}
