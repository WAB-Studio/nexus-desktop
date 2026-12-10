//! RF-28: two channels, `app` (the meeting app's process tree) and `mic`, each written as
//! mono 16-bit WAV chunks of `CHUNK_SECONDS`. Every write updates the WAV header, so after a
//! cut each chunk on disk is a valid file holding everything captured up to ~100 ms before.

use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};

use hound::{SampleFormat, WavSpec, WavWriter};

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
}

/// Sees every block of samples as it is written: the live captions (RF-30).
pub type Tap = Arc<dyn Fn(Channel, &[i16]) + Send + Sync>;

/// A recording in progress. Only exists while recording: stopping consumes it.
pub struct Recording {
    dir: PathBuf,
    stop: Arc<AtomicBool>,
    /// While set, both channels keep reading and drop what they hear: nothing is written.
    paused: Arc<AtomicBool>,
    channels: Vec<JoinHandle<()>>,
}

impl Recording {
    /// `dir` must exist and already hold the manifest; `mic` is a device id (`None`: the default
    /// one). The `tap` is dropped when both channels end.
    pub fn start(
        dir: PathBuf,
        capture: &Arc<dyn AudioCapture>,
        process_id: u32,
        mic: Option<String>,
        tap: Option<Tap>,
    ) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let paused = Arc::new(AtomicBool::new(false));
        let channels = [
            (AudioSource::Process(process_id), Channel::App),
            (AudioSource::Microphone(mic), Channel::Mic),
        ]
        .into_iter()
        .map(|(source, channel)| {
            let (capture, dir) = (capture.clone(), dir.clone());
            let flags = Flags {
                stop: stop.clone(),
                paused: paused.clone(),
            };
            let tap = tap.clone();
            thread::spawn(move || record_channel(&*capture, source, &dir, channel, &flags, tap))
        })
        .collect();
        Self {
            dir,
            stop,
            paused,
            channels,
        }
    }

    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn stop(self) -> PathBuf {
        self.stop.store(true, Ordering::Relaxed);
        for channel in self.channels {
            let _ = channel.join();
        }
        self.dir
    }
}

struct Flags {
    stop: Arc<AtomicBool>,
    paused: Arc<AtomicBool>,
}

/// A channel that can't open, or fails midway, just ends: the other one keeps recording.
fn record_channel(
    capture: &dyn AudioCapture,
    source: AudioSource,
    dir: &Path,
    channel: Channel,
    flags: &Flags,
    tap: Option<Tap>,
) {
    let Ok(mut stream) = capture.open(source) else {
        return;
    };
    let mut chunks = Chunks::new(dir, channel.name(), stream.sample_rate());
    while !flags.stop.load(Ordering::Relaxed) {
        let Ok(samples) = stream.read() else {
            return;
        };
        if flags.paused.load(Ordering::Relaxed) {
            continue;
        }
        if chunks.write(&samples).is_err() {
            return;
        }
        if let Some(tap) = &tap {
            tap(channel, &samples);
        }
    }
}

struct Chunks {
    prefix: PathBuf,
    spec: WavSpec,
    per_chunk: usize,
    next_index: u32,
    in_chunk: usize,
    writer: Option<WavWriter<BufWriter<File>>>,
}

impl Chunks {
    fn new(dir: &Path, name: &str, sample_rate: u32) -> Self {
        Self {
            prefix: dir.join(name),
            spec: WavSpec {
                channels: 1,
                sample_rate,
                bits_per_sample: 16,
                sample_format: SampleFormat::Int,
            },
            // At least one sample, so a device reporting 0 Hz can't loop forever on empty chunks.
            per_chunk: (sample_rate.saturating_mul(CHUNK_SECONDS) as usize).max(1),
            next_index: 0,
            in_chunk: 0,
            writer: None,
        }
    }

    fn write(&mut self, mut samples: &[i16]) -> hound::Result<()> {
        while !samples.is_empty() {
            if self.writer.is_none() || self.in_chunk == self.per_chunk {
                self.next_chunk()?;
            }
            let room = self.per_chunk - self.in_chunk;
            let (now, rest) = samples.split_at(room.min(samples.len()));
            let Some(writer) = self.writer.as_mut() else {
                return Ok(()); // `next_chunk` always opens one
            };
            for &sample in now {
                writer.write_sample(sample)?;
            }
            self.in_chunk += now.len();
            samples = rest;
        }
        match &mut self.writer {
            Some(writer) => writer.flush(),
            None => Ok(()),
        }
    }

    fn next_chunk(&mut self) -> hound::Result<()> {
        if let Some(full) = self.writer.take() {
            full.finalize()?;
        }
        let path = format!("{}-{:04}.wav", self.prefix.display(), self.next_index);
        self.writer = Some(WavWriter::create(path, self.spec)?);
        self.next_index += 1;
        self.in_chunk = 0;
        Ok(())
    }
}
