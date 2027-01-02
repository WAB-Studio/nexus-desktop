//! What one short dictation costs (RF-06, RNF-02): latency, peak private bytes and CPU time of the
//! Whisper adapter on a phrase with a second of silence around it, as Ctrl+Space records it. Opt-in: it
//! needs a model file and 16 kHz mono WAV phrases. From `src-tauri/`:
//! `NEXUS_WHISPER_MODEL=<ggml file> NEXUS_WHISPER_CLIPS=<a.wav;b.wav> cargo test --release --test whisper_cost -- --ignored --nocapture`
#![cfg(windows)]

use std::path::PathBuf;
use std::time::Instant;

use nexus_lib::adapters::whisper::WhisperStt;
use windows::Win32::Foundation::FILETIME;
use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};

const MB: usize = 1024 * 1024;
/// The default `small` model (8-bit, ~250 MB) plus whisper's state (~650 MB); full precision peaked at ~1135 MB.
const PEAK_LIMIT_MB: usize = 1_000;

#[test]
#[ignore = "needs a Whisper model and WAV phrases"]
fn a_short_dictation_is_cheap() {
    let model =
        PathBuf::from(std::env::var_os("NEXUS_WHISPER_MODEL").expect("NEXUS_WHISPER_MODEL"));
    let clips = std::env::var("NEXUS_WHISPER_CLIPS").expect("NEXUS_WHISPER_CLIPS");
    let stt = WhisperStt::new(model.clone());
    for clip in clips.split(';') {
        let (cpu, started) = (cpu_seconds(), Instant::now());
        stt.prepare_with(&model).unwrap();
        let heard = stt.transcribe_with(&model, &padded(clip), &["es", "en"]);
        let (text, _) = heard.unwrap();
        println!(
            "{clip}: {:.2} s, {:.1} s of CPU, peak {} MB: {text}",
            started.elapsed().as_secs_f64(),
            cpu_seconds() - cpu,
            peak_private_mb()
        );
    }
    assert!(
        peak_private_mb() < PEAK_LIMIT_MB,
        "peak {} MB",
        peak_private_mb()
    );
}

/// The state is reused, so a phrase must be heard the same after a long recording as with the model just loaded. The
/// first clip is the long one (a minute); each of the others is heard after it.
#[test]
#[ignore = "needs a Whisper model and WAV phrases"]
fn a_long_recording_leaves_nothing_in_the_next_ones() {
    let model =
        PathBuf::from(std::env::var_os("NEXUS_WHISPER_MODEL").expect("NEXUS_WHISPER_MODEL"));
    let clips = std::env::var("NEXUS_WHISPER_CLIPS").expect("NEXUS_WHISPER_CLIPS");
    let (long, phrases) = clips.split_once(';').expect("a long clip and a phrase");
    let hear = |stt: &WhisperStt, clip| {
        let heard = stt.transcribe_with(&model, &padded(clip), &["en"]);
        heard.unwrap().0
    };
    for phrase in phrases.split(';') {
        let stt = WhisperStt::new(model.clone());
        let alone = hear(&stt, phrase);
        hear(&stt, long);
        assert_eq!(hear(&stt, phrase), alone, "{phrase}");
    }
}

/// The phrase with a second of silence before and after.
fn padded(clip: &str) -> Vec<f32> {
    let reader = hound::WavReader::open(clip).unwrap();
    assert_eq!(reader.spec().sample_rate, 16_000);
    let silence = std::iter::repeat_n(0.0, 16_000);
    let speech = reader
        .into_samples::<i16>()
        .map(|s| s.unwrap() as f32 / 32_768.0);
    silence.clone().chain(speech).chain(silence).collect()
}

fn peak_private_mb() -> usize {
    let mut counters = PROCESS_MEMORY_COUNTERS::default();
    let size = std::mem::size_of_val(&counters) as u32;
    unsafe { GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, size).unwrap() };
    counters.PeakPagefileUsage / MB
}

fn cpu_seconds() -> f64 {
    let (mut created, mut exited, mut kernel, mut user) = Default::default();
    unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
        .unwrap()
    };
    let seconds =
        |t: FILETIME| ((t.dwHighDateTime as u64) << 32 | t.dwLowDateTime as u64) as f64 / 1e7;
    seconds(kernel) + seconds(user)
}
