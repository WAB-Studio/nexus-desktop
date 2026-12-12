//! One channel's thread: opens what it is asked to hear, writes every block to the chunks (with silence where
//! its source gave nothing, so both channels keep the meeting's clock), measures it, and lives on when its
//! source ends on its own, until it is asked for another one or the recording stops.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use super::chunks::Chunks;
use super::{Channel, ChannelNow, Levels, Tap};
use crate::modules::meetings::manifest::{add_pause, now_ms};
use crate::modules::meetings::meter::levels;
use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream};

/// How long a channel without a source waits before looking for a request again.
const IDLE: Duration = Duration::from_millis(100);
/// Behind the meeting's clock by more than this (seconds), a channel writes the missing time as silence:
/// a loopback gives nothing while nothing plays, and a source opened late starts behind.
const SLACK: f64 = 0.2;
/// A channel's loop comes round every ~30 ms: a longer gap between two rounds, on the monotonic or the wall clock,
/// is the PC asleep (or the clock moved), never recorded time.
const ASLEEP: Duration = Duration::from_secs(30);
/// A block peaking above this (dBFS) counts as heard.
const HEARD_DBFS: f32 = -60.0;

type Answer = Sender<Result<(), PortError>>;

/// What a channel's thread shares with its recording.
#[derive(Default)]
pub(super) struct Line {
    /// The source asked for and where the answer goes; taken by the thread.
    wanted: Mutex<Option<(Option<AudioSource>, Answer)>>,
    now: Mutex<ChannelNow>,
}

impl Line {
    /// A request already waiting is dropped: its asker gets no answer (a closed channel).
    pub fn want(&self, source: Option<AudioSource>) -> Receiver<Result<(), PortError>> {
        let (answer, answered) = mpsc::channel();
        *lock(&self.wanted) = Some((source, answer));
        answered
    }

    pub fn now(&self) -> ChannelNow {
        lock(&self.now).clone()
    }
}

pub(super) struct Run {
    pub capture: Arc<dyn AudioCapture>,
    pub channel: Channel,
    pub dir: PathBuf,
    pub stop: Arc<AtomicBool>,
    pub paused: Arc<AtomicBool>,
    pub line: Arc<Line>,
    pub tap: Option<Tap>,
    pub levels: Option<Levels>,
}

pub(super) fn run(run: &Run) {
    // Declared before the chunks, so a stream is always dropped after its files are closed.
    let mut stream: Option<Box<dyn AudioStream>> = None;
    let mut chunks = Chunks::new(&run.dir, run.channel.name());
    let mut clock = Clock::new();
    while !run.stop.load(Ordering::Relaxed) {
        let wanted = lock(&run.line.wanted).take();
        if let Some((source, answer)) = wanted {
            match source.map(|s| run.capture.open(s)).transpose() {
                Ok(next) => {
                    chunks.close();
                    *lock(&run.line.now) = ChannelNow {
                        since_ms: next.is_some().then(now_ms),
                        stopped_at_ms: None,
                        heard: false,
                    };
                    stream = next;
                    // The switch stopped waiting for the answer (it timed out): it already counts as failed.
                    let _ = answer.send(Ok(()));
                }
                Err(e) => {
                    // Nothing to go on with: the channel is stopped until another source opens.
                    if stream.is_none() {
                        lock(&run.line.now).stopped_at_ms = Some(now_ms());
                    }
                    // As above: a switch that timed out no longer waits.
                    let _ = answer.send(Err(e));
                }
            }
        }
        let paused = run.paused.load(Ordering::Relaxed);
        let Some(live) = stream.as_mut() else {
            thread::sleep(IDLE);
            tick(run, &mut clock, paused);
            continue;
        };
        let rate = live.sample_rate().max(1);
        let Ok(samples) = live.read() else {
            stopped(run, &mut chunks);
            stream = None;
            continue;
        };
        tick(run, &mut clock, paused);
        let (rms, peak) = levels(&samples);
        if let Some(levels) = &run.levels {
            levels(run.channel, rms, peak);
        }
        if peak > HEARD_DBFS {
            lock(&run.line.now).heard = true;
        }
        if paused || samples.is_empty() {
            continue;
        }
        let block = samples.len() as f64 / f64::from(rate);
        let missing = clock.behind(block);
        let written = chunks
            .silence(rate, (missing * f64::from(rate)) as usize)
            .and_then(|()| chunks.write(rate, &samples));
        if written.is_err() {
            stopped(run, &mut chunks);
            stream = None;
            continue;
        }
        if let Some(tap) = &run.tap {
            tap(run.channel, &samples);
        }
    }
}

/// The source ended on its own (or the disk refused it): its chunk is closed before the stream goes.
fn stopped(run: &Run, chunks: &mut Chunks) {
    chunks.close();
    lock(&run.line.now).stopped_at_ms = Some(now_ms());
}

/// Counts the time since the last round; a sleep is left out of both channels' clocks, and "the others" channel
/// writes it to the manifest as a pause, so the meeting's length leaves it out too (a pause already running
/// counts it).
fn tick(run: &Run, clock: &mut Clock, paused: bool) {
    let Some((since_ms, asleep_ms)) = clock.tick(paused) else {
        return;
    };
    log::info!("recording resumed after {} s asleep", asleep_ms / 1000);
    if run.channel == Channel::App
        && !paused
        && let Err(e) = add_pause(&run.dir, since_ms, asleep_ms)
    {
        log::warn!("a sleep not written to the manifest: {:?}", e.kind());
    }
}

/// The meeting's clock as one channel counts it: time recorded, pauses left out, against audio written.
struct Clock {
    last: Instant,
    last_wall_ms: u64,
    active: f64,
    written: f64,
}

impl Clock {
    fn new() -> Self {
        Self {
            last: Instant::now(),
            last_wall_ms: now_ms(),
            active: 0.0,
            written: 0.0,
        }
    }

    /// `Some((since, ms))` when the gap since the last tick was a sleep: not counted, so no silence is written for it.
    fn tick(&mut self, paused: bool) -> Option<(u64, u64)> {
        let (now, wall_ms) = (Instant::now(), now_ms());
        let since_ms = self.last_wall_ms;
        let gap = now - self.last;
        // The manifest's length runs on the wall clock: what it moved forward is the pause to leave out.
        let forward_ms = wall_ms.saturating_sub(self.last_wall_ms);
        let wall_gap = Duration::from_millis(wall_ms.abs_diff(self.last_wall_ms));
        self.last = now;
        self.last_wall_ms = wall_ms;
        if gap.max(wall_gap) > ASLEEP {
            return Some((since_ms, forward_ms));
        }
        if !paused {
            self.active += gap.as_secs_f64();
        }
        None
    }

    /// Seconds of silence to write before a block `block` seconds long; both count as written.
    fn behind(&mut self, block: f64) -> f64 {
        let missing = self.active - self.written - block;
        let silence = if missing > SLACK { missing } else { 0.0 };
        self.written += silence + block;
        silence
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
