//! RF-28: two channels, `app` ("the others": one program or everything the machine plays) and `mic` (a
//! microphone, or none), each written as mono 16-bit WAV chunks of `CHUNK_SECONDS`. Every write updates the
//! WAV header, so after a cut each chunk on disk is a valid file holding everything captured up to ~30 ms
//! before. Either channel can change its source mid-recording; one whose source ends on its own leaves the
//! other recording.

mod channel;
mod chunks;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
use std::thread::{self, JoinHandle};

use serde::Serialize;

use super::manifest;
use super::sources::{Mic, Moved, Others};
use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource};

pub const CHUNK_SECONDS: u32 = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    App,
    Mic,
}

impl Channel {
    /// The chunk files' prefix: `app-0000.wav`, `mic-0000.wav`.
    pub fn name(self) -> &'static str {
        match self {
            Self::App => "app",
            Self::Mic => "mic",
        }
    }

    fn index(self) -> usize {
        match self {
            Self::App => 0,
            Self::Mic => 1,
        }
    }
}

/// Sees every block of samples as it is written: the live captions (RF-30).
pub type Tap = Arc<dyn Fn(Channel, &[i16]) + Send + Sync>;
/// Every block's RMS and peak in dBFS, paused or not: the view's meters.
pub type Levels = Arc<dyn Fn(Channel, f32, f32) + Send + Sync>;

/// What one channel does now, for the view.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct ChannelNow {
    /// Since when it hears its current source; `None` while it has none (no microphone chosen).
    pub since_ms: Option<u64>,
    /// Its source ended on its own (device unplugged, program gone) or couldn't open: when.
    pub stopped_at_ms: Option<u64>,
    /// Something above silence came since `since_ms`.
    pub heard: bool,
}

/// A recording in progress. Only exists while recording: stopping consumes it.
pub struct Recording {
    dir: PathBuf,
    stop: Arc<AtomicBool>,
    /// While set, both channels keep reading and drop what they hear: nothing is written.
    paused: Arc<AtomicBool>,
    /// When the pause running now began; the pauses before it, in ms.
    paused_since: Option<u64>,
    paused_ms: u64,
    /// What each channel was last asked to hear and opened.
    pub others: Others,
    pub mic: Option<Mic>,
    /// The program "the others" follow is no longer running.
    pub program_gone: bool,
    /// The last time Windows moved a channel to another default device.
    pub moved: Option<Moved>,
    lines: [Arc<channel::Line>; 2],
    threads: Vec<JoinHandle<()>>,
}

impl Recording {
    /// `dir` must exist and already hold the manifest. The hooks are dropped when both channels end.
    pub fn start(
        dir: PathBuf,
        capture: &Arc<dyn AudioCapture>,
        others: Others,
        mic: Option<Mic>,
        tap: Option<Tap>,
        levels: Option<Levels>,
    ) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let paused = Arc::new(AtomicBool::new(false));
        let lines = [Channel::App, Channel::Mic].map(|_| Arc::new(channel::Line::default()));
        let first = [Some(others.source()), mic.as_ref().map(Mic::source)];
        let threads = [Channel::App, Channel::Mic]
            .into_iter()
            .zip(first)
            .map(|(channel, source)| {
                let line = lines[channel.index()].clone();
                drop(line.want(source)); // nobody waits for the first answer
                let run = channel::Run {
                    capture: capture.clone(),
                    channel,
                    dir: dir.clone(),
                    stop: stop.clone(),
                    paused: paused.clone(),
                    line,
                    tap: tap.clone(),
                    levels: levels.clone(),
                };
                thread::spawn(move || channel::run(&run))
            })
            .collect();
        Self {
            dir,
            stop,
            paused,
            paused_since: None,
            paused_ms: 0,
            others,
            mic,
            program_gone: false,
            moved: None,
            lines,
            threads,
        }
    }

    /// A pause that ends is added to the manifest's `paused_ms`, so the meeting's length leaves it out even
    /// after a cut.
    pub fn set_paused(&mut self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
        let now = manifest::now_ms();
        match (paused, self.paused_since) {
            (true, None) => self.paused_since = Some(now),
            (false, Some(since)) => {
                let pause = now.saturating_sub(since);
                self.paused_ms += pause;
                self.paused_since = None;
                if let Err(e) = manifest::add_pause(&self.dir, since, pause) {
                    log::warn!("a pause not written to the manifest: {:?}", e.kind());
                }
            }
            _ => {}
        }
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    /// The pauses that ended, in ms, and when the one running now began.
    pub fn pauses(&self) -> (u64, Option<u64>) {
        (self.paused_ms, self.paused_since)
    }

    pub fn now(&self, channel: Channel) -> ChannelNow {
        self.lines[channel.index()].now()
    }

    /// Asks `channel` to hear `source` instead (`None`: nothing). The answer comes once the new source is open,
    /// or couldn't be: then the channel goes on with the old one.
    pub fn switch(
        &self,
        channel: Channel,
        source: Option<AudioSource>,
    ) -> Receiver<Result<(), PortError>> {
        self.lines[channel.index()].want(source)
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn stop(mut self) -> PathBuf {
        self.set_paused(false);
        self.stop.store(true, Ordering::Relaxed);
        for thread in self.threads {
            if thread.join().is_err() {
                log::warn!("a recording channel's thread panicked while stopping");
            }
        }
        self.dir
    }
}
