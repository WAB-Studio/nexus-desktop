//! Test plan, flow 5 (the recorder card's meters, RF-28): before recording, the chosen sources are measured
//! and their levels reach the view; a microphone that won't open is tried again, and a new default microphone
//! is opened as soon as Windows names it.

use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use nexus_lib::modules::meetings::meter::{Level, Meter, OnLevel};
use nexus_lib::ports::PortError;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream, Device};

/// Half of full scale: -6 dBFS.
const HALF: i16 = i16::MAX / 2;

/// Windows' default microphone and every device a microphone stream was opened on. The first microphone open is
/// refused, as when another program holds it in exclusive mode.
#[derive(Default)]
struct FakeCapture {
    default_mic: Mutex<String>,
    mic_opens: Mutex<Vec<String>>,
    refused_once: Mutex<bool>,
}

struct HalfScale;

impl AudioCapture for FakeCapture {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        if let AudioSource::Microphone(id) = source {
            let mut refused = self.refused_once.lock().unwrap();
            if !*refused {
                *refused = true;
                return Err(PortError::Failed("held in exclusive mode".into()));
            }
            let device = id.unwrap_or_else(|| self.default_mic.lock().unwrap().clone());
            self.mic_opens.lock().unwrap().push(device);
        }
        Ok(Box::new(HalfScale))
    }

    fn default_device(&self, microphone: bool) -> Option<Device> {
        microphone.then(|| Device {
            id: self.default_mic.lock().unwrap().clone(),
            name: "Headset".into(),
        })
    }
}

impl AudioStream for HalfScale {
    fn sample_rate(&self) -> u32 {
        16_000
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        thread::sleep(Duration::from_millis(10));
        Ok(vec![HALF; 160])
    }
}

fn wait_until(what: &str, done: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !done() {
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn meters_reach_the_view_retry_a_refused_mic_and_follow_the_default() {
    let fake = Arc::new(FakeCapture::default());
    *fake.default_mic.lock().unwrap() = "headset".into();
    let capture: Arc<dyn AudioCapture> = fake.clone();
    let levels: Arc<Mutex<Vec<Level>>> = Arc::default();
    let seen = levels.clone();
    let on_level: OnLevel = Arc::new(move |level| {
        seen.lock().unwrap().push(level);
        true
    });
    let heard = |channel: &str| {
        levels
            .lock()
            .unwrap()
            .iter()
            .any(|l| l.channel == channel && l.meeting.is_none() && (l.peak + 6.0).abs() < 0.1)
    };

    let mut meter = Meter::default();
    meter.start(
        &capture,
        Some(AudioSource::System),
        Some(AudioSource::Microphone(None)),
        on_level,
    );

    // "The others" from the start; the refused mic reads as silence, then is heard once it opens again.
    wait_until("the others' level", || heard("app"));
    wait_until("the mic's level", || heard("mic"));
    assert!(
        levels
            .lock()
            .unwrap()
            .iter()
            .any(|l| l.channel == "mic" && l.peak <= -100.0),
        "a refused mic reads as silence meanwhile"
    );
    assert_eq!(*fake.mic_opens.lock().unwrap(), ["headset"]);

    // Windows makes another microphone the default: the meter opens it.
    *fake.default_mic.lock().unwrap() = "webcam".into();
    wait_until("the new default opened", || {
        fake.mic_opens.lock().unwrap().last().map(String::as_str) == Some("webcam")
    });

    meter.stop();
}
