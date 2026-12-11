//! Soak (RNF-02): a simulated 8-hour day on an accelerated clock, to find what grows. TimeLog tracks the whole day
//! (and uploads hourly), Inbox deliveries arrive over Realtime (whose socket drops now and then), three dictations
//! go through Whisper and one hour-long meeting records with live captions, all against local fakes. Every ten
//! simulated minutes it samples this process (working set, private bytes, CPU, handles, threads) and the SQLite
//! file, then writes a table and the trend to the job summary and fails on growth. Opt-in, for CI's soak job;
//! from `src-tauri/`:
//! `NEXUS_SOAK_WHISPER=<ggml model> cargo test --release --test soak -- --ignored --nocapture`
//! `NEXUS_SOAK_SPEED` (default 30: one simulated minute every 2 s) changes the pace. Not faster: one CPU
//! transcription takes 30-90 s of wall time on the runner, and three must fit in the day with their idle times.
#![cfg(windows)]

#[path = "../common/mod.rs"]
mod common;
mod day;
mod fakes;
mod probe;

use std::io::Write;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::thread;
use std::time::Duration;

use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::held_notifier::HeldNotifier;
use nexus_lib::modules::timelog::rules::Exclusions;
use nexus_lib::modules::timelog::tracker::{SAMPLE_INTERVAL, Sources, Tracker};
use nexus_lib::modules::timelog::upload;
use tauri::async_runtime::block_on;

use common::FakeSecrets;
use fakes::{CountingNotifier, Desk, SimClock};
use probe::{Probe, report};

pub const DAY: u64 = 8 * 60;
pub const SAMPLE_EVERY: u64 = 10;
const UPLOAD_EVERY: u64 = 60;
/// `WhisperStt` lets the model go 60 s (wall clock) after its last use.
const WHISPER_IDLE: Duration = Duration::from_secs(60);

#[test]
#[ignore = "about 16 minutes; CI's soak job runs it (see the header)"]
fn an_eight_hour_day_does_not_grow() {
    let speed = std::env::var("NEXUS_SOAK_SPEED").map_or(30, |s| s.parse().unwrap());
    let clock = Arc::new(SimClock::new(speed));
    let dir = std::env::temp_dir().join(format!("nexus-soak-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let db = dir.join("nexus.db");
    let store = Arc::new(SqlCipherStore::open(&db, &FakeSecrets::default()).unwrap());
    let shown = Arc::new(CountingNotifier::default());
    let held = Arc::new(HeldNotifier::new(shown.clone()));
    let whisper_idle_minutes = (WHISPER_IDLE * speed).as_secs() / 60;

    let timelog = thread::spawn({
        let (clock, store) = (clock.clone(), store.clone());
        move || track_the_day(clock, store)
    });
    let inbox = block_on(day::inbox_over_realtime(clock.clone(), held.clone()));
    let whisper_until = Arc::new(AtomicU64::new(0));
    let dictation = thread::spawn({
        let (clock, until) = (clock.clone(), whisper_until.clone());
        move || day::dictate(&clock, whisper_idle_minutes, &until)
    });
    let meeting = thread::spawn({
        let (clock, dir, held) = (clock.clone(), dir.clone(), held.clone());
        move || day::record_a_meeting(&clock, dir, &held)
    });

    let mut probe = Probe::new();
    let mut samples = Vec::new();
    for minute in (0..=DAY).step_by(SAMPLE_EVERY as usize) {
        clock.until(minute);
        let whisper = whisper_until.load(Ordering::SeqCst);
        let sample = probe.sample(minute, &db, day::going_on(minute, whisper));
        println!("{}", probe::row(&sample));
        samples.push(sample);
    }

    let (ticks, uploaded) = timelog.join().unwrap();
    let mut checks = vec![(
        format!("TimeLog: {ticks} samples, {uploaded} bytes of summaries uploaded hourly"),
        ticks > 0 && uploaded > 0,
    )];
    checks.extend(inbox.finish(&shown, &held));
    checks.extend(meeting.join().unwrap());
    let dictations = dictation.join().unwrap();
    checks.extend(day::whisper_checks(
        &samples,
        dictations,
        whisper_idle_minutes,
    ));

    let (markdown, flags) = report(&samples, &checks, speed);
    println!("{markdown}");
    if let Ok(summary) = std::env::var("GITHUB_STEP_SUMMARY") {
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(summary)
            .unwrap();
        writeln!(file, "{markdown}").unwrap();
    }
    drop(store);
    let _ = std::fs::remove_dir_all(&dir);
    assert!(flags.is_empty(), "the day grew: {flags:#?}");
}

/// The tracker every 5 simulated seconds, as `TrackerService` runs it, and TimeLog's hourly upload. Returns the
/// samples taken and the summary bytes sent.
fn track_the_day(clock: Arc<SimClock>, store: Arc<SqlCipherStore>) -> (usize, usize) {
    let sources = Sources {
        watcher: Box::new(Desk(clock.clone())),
        bar: Box::new(Desk(clock.clone())),
        history: Box::new(Desk(clock.clone())),
    };
    let skip = Exclusions::parse("bank.example\n1password.exe\n");
    let mut tracker = Tracker::new(sources, skip.clone(), store.clone());
    let (mut ticks, mut next_upload) = (0, UPLOAD_EVERY);
    let sent = Arc::new(AtomicUsize::new(0));
    while clock.minute() < DAY {
        tracker.tick(clock.now());
        ticks += 1;
        if clock.minute() >= next_upload {
            next_upload += UPLOAD_EVERY;
            let sent = sent.clone();
            let send = move |body: serde_json::Value| {
                sent.fetch_add(body.to_string().len(), Ordering::SeqCst);
                async { Ok(()) }
            };
            block_on(upload::upload(
                store.as_ref(),
                &skip,
                "soak-pc",
                clock.now(),
                None,
                send,
            ))
            .unwrap();
        }
        thread::sleep(clock.real(SAMPLE_INTERVAL));
    }
    (ticks, sent.load(Ordering::SeqCst))
}
