//! A channel's samples as FLAC, the upload to Deepgram (RF-30). Lossless, about a third of the WAV: Deepgram ends a
//! pre-recorded request at ten minutes counting the upload, and a long meeting's WAV didn't make it in time.
//! Encoded a block at a time into the file, so a 3-hour channel never sits whole in memory (RNF-02).

use std::fs::File;
use std::io::{self, BufWriter, Seek, SeekFrom, Write};
use std::path::Path;

use flacenc::bitsink::ByteSink;
use flacenc::component::{BitRepr, Stream};
use flacenc::config;
use flacenc::encode_fixed_size_frame;
use flacenc::error::Verify;
use flacenc::source::{Context, Fill, FrameBuf};

const BITS: usize = 16;
const BLOCK: usize = 4096;

/// Writes `samples` (interleaved when `channels` > 1) to `path`; how many samples per channel it holds.
pub fn write(
    path: &Path,
    channels: usize,
    sample_rate: usize,
    samples: impl Iterator<Item = i16>,
) -> io::Result<u64> {
    let mut file = BufWriter::new(File::create(path)?);
    let count = encode(&mut file, channels, sample_rate, samples)?;
    file.flush()?;
    Ok(count)
}

/// `write` to anything, as memory for a short sound.
pub fn encode(
    mut file: impl Write + Seek,
    channels: usize,
    sample_rate: usize,
    samples: impl Iterator<Item = i16>,
) -> io::Result<u64> {
    let config = config::Encoder::default()
        .into_verified()
        .map_err(|(_, e)| other(e))?;
    let mut stream = Stream::new(sample_rate, channels, BITS).map_err(other)?;
    // The header goes first and again at the end: only then are the length, MD5 and frame sizes known.
    put(&mut file, &stream)?;
    let mut buffers = (
        FrameBuf::with_size(channels, BLOCK).map_err(other)?,
        Context::new(BITS, channels),
    );
    let mut samples = samples.map(i32::from);
    let mut block = Vec::with_capacity(BLOCK * channels);
    loop {
        block.clear();
        block.extend(samples.by_ref().take(BLOCK * channels));
        if block.len() < channels {
            break;
        }
        block.truncate(block.len() / channels * channels);
        buffers.fill_interleaved(&block).map_err(other)?;
        let number = buffers.1.current_frame_number().unwrap_or_default();
        let frame = encode_fixed_size_frame(&config, &buffers.0, number, stream.stream_info())
            .map_err(other)?;
        stream.stream_info_mut().update_frame_info(&frame);
        put(&mut file, &frame)?;
    }
    stream
        .stream_info_mut()
        .set_md5_digest(&buffers.1.md5_digest());
    file.seek(SeekFrom::Start(0))?;
    put(&mut file, &stream)?;
    Ok(stream.stream_info().total_samples() as u64)
}

fn put(file: &mut impl Write, part: &impl BitRepr) -> io::Result<()> {
    let mut sink = ByteSink::new();
    part.write(&mut sink)
        .map_err(|e| io::Error::other(format!("{e:?}")))?;
    file.write_all(sink.as_slice())
}

fn other(e: impl std::fmt::Debug) -> io::Error {
    io::Error::other(format!("{e:?}"))
}
