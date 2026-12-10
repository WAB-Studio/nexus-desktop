//! A channel's WAV chunks, `<channel>-NNNN.wav`, each at most `CHUNK_SECONDS` long.

use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};

use hound::{SampleFormat, WavSpec, WavWriter};

use super::CHUNK_SECONDS;

pub(super) struct Chunks {
    prefix: PathBuf,
    next_index: u32,
    open: Option<Open>,
}

struct Open {
    writer: WavWriter<BufWriter<File>>,
    rate: u32,
    /// Samples the chunk still takes.
    room: usize,
}

impl Chunks {
    pub fn new(dir: &Path, name: &str) -> Self {
        Self {
            prefix: dir.join(name),
            next_index: 0,
            open: None,
        }
    }

    /// Samples at `rate`; a new rate starts a new chunk.
    pub fn write(&mut self, rate: u32, mut samples: &[i16]) -> hound::Result<()> {
        while !samples.is_empty() {
            if !self
                .open
                .as_ref()
                .is_some_and(|open| open.rate == rate && open.room > 0)
            {
                self.next_chunk(rate)?;
            }
            let Some(open) = self.open.as_mut() else {
                return Ok(()); // `next_chunk` always opens one
            };
            let (now, rest) = samples.split_at(open.room.min(samples.len()));
            for &sample in now {
                open.writer.write_sample(sample)?;
            }
            open.room -= now.len();
            samples = rest;
        }
        match &mut self.open {
            Some(open) => open.writer.flush(),
            None => Ok(()),
        }
    }

    /// `count` samples of silence, a second at a time.
    pub fn silence(&mut self, rate: u32, mut count: usize) -> hound::Result<()> {
        let second = vec![0; rate.max(1) as usize];
        while count > 0 {
            let now = count.min(second.len());
            self.write(rate, &second[..now])?;
            count -= now;
        }
        Ok(())
    }

    /// Finishes the chunk being written; the next write starts a new one.
    pub fn close(&mut self) {
        if let Some(open) = self.open.take()
            && let Err(e) = open.writer.finalize()
        {
            log::warn!("a meeting chunk not finished: {e}");
        }
    }

    fn next_chunk(&mut self, rate: u32) -> hound::Result<()> {
        self.close();
        let path = format!("{}-{:04}.wav", self.prefix.display(), self.next_index);
        let spec = WavSpec {
            channels: 1,
            sample_rate: rate,
            bits_per_sample: 16,
            sample_format: SampleFormat::Int,
        };
        self.open = Some(Open {
            writer: WavWriter::create(path, spec)?,
            rate,
            // At least one sample, so a device reporting 0 Hz can't loop forever on empty chunks.
            room: (rate.saturating_mul(CHUNK_SECONDS) as usize).max(1),
        });
        self.next_index += 1;
        Ok(())
    }
}
