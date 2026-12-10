//! The audio the detail's player plays, read by byte ranges (the webview asks for a range at a time), so a
//! 3-hour meeting is never held in memory whole: Meeting Transcriber's `audio.wav` as it is, else both
//! channels' chunks mixed into one WAV as each range is read.

use std::fs::File;
use std::io::{self, BufReader, ErrorKind, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use hound::{WavReader, WavSpec};
use uuid::Uuid;

use super::artifacts::MT_AUDIO;
use super::recorder::Channel;

/// A canonical WAV header: RIFF, `fmt ` (PCM) and the `data` chunk's header.
const HEADER: u64 = 44;
const BYTES_PER_SAMPLE: u64 = 2;

pub struct Audio {
    len: u64,
    source: Source,
}

enum Source {
    File(PathBuf),
    Mixed {
        header: Vec<u8>,
        app: Vec<Chunk>,
        mic: Vec<Chunk>,
    },
}

/// One chunk file of a channel and how many samples it holds.
struct Chunk {
    path: PathBuf,
    samples: u64,
}

/// `None` without audio. The id is a parsed `Uuid`, so the folder can't be outside `root`.
pub fn open(root: &Path, id: Uuid) -> io::Result<Option<Audio>> {
    let dir = root.join(id.to_string());
    let whole = dir.join(MT_AUDIO);
    match whole.metadata() {
        Ok(meta) => {
            return Ok(Some(Audio {
                len: meta.len(),
                source: Source::File(whole),
            }));
        }
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(e),
        Err(_) => {}
    }
    if !dir.exists() {
        return Ok(None);
    }
    let (app, app_spec) = chunks(&dir, Channel::App)?;
    let (mic, mic_spec) = chunks(&dir, Channel::Mic)?;
    let Some(spec) = app_spec.or(mic_spec) else {
        return Ok(None);
    };
    let total = |chunks: &[Chunk]| chunks.iter().map(|c| c.samples).sum::<u64>();
    let data = total(&app).max(total(&mic)) * BYTES_PER_SAMPLE;
    Ok(Some(Audio {
        len: HEADER + data,
        source: Source::Mixed {
            header: header(spec, data),
            app,
            mic,
        },
    }))
}

impl Audio {
    pub fn size(&self) -> u64 {
        self.len
    }

    /// Bytes `start..end` (end excluded, within `len`).
    pub fn read(&self, start: u64, end: u64) -> io::Result<Vec<u8>> {
        match &self.source {
            Source::File(path) => {
                let mut file = File::open(path)?;
                file.seek(SeekFrom::Start(start))?;
                let mut bytes = Vec::new();
                file.take(end - start).read_to_end(&mut bytes)?;
                Ok(bytes)
            }
            Source::Mixed { header, app, mic } => {
                let mut bytes: Vec<u8> = header
                    .iter()
                    .copied()
                    .skip(start as usize)
                    .take(end.min(HEADER).saturating_sub(start) as usize)
                    .collect();
                if end > HEADER {
                    // Whole samples around the range, then cut to its bytes.
                    let from = start.max(HEADER) - HEADER;
                    let to = end - HEADER;
                    let first = from / BYTES_PER_SAMPLE;
                    let count = to.div_ceil(BYTES_PER_SAMPLE) - first;
                    let (a, m) = (samples(app, first, count)?, samples(mic, first, count)?);
                    let mixed: Vec<u8> = (0..count as usize)
                        .flat_map(|i| {
                            let sum = i32::from(a.get(i).copied().unwrap_or(0))
                                + i32::from(m.get(i).copied().unwrap_or(0));
                            (sum.clamp(i32::from(i16::MIN), i32::from(i16::MAX)) as i16)
                                .to_le_bytes()
                        })
                        .collect();
                    let skip = (from - first * BYTES_PER_SAMPLE) as usize;
                    bytes.extend_from_slice(&mixed[skip..skip + (to - from) as usize]);
                }
                Ok(bytes)
            }
        }
    }
}

/// The channel's chunk files in order, with the first one's format; no chunk, no format.
fn chunks(dir: &Path, channel: Channel) -> io::Result<(Vec<Chunk>, Option<WavSpec>)> {
    let prefix = format!("{}-", channel.name());
    let mut paths: Vec<PathBuf> = std::fs::read_dir(dir)?
        .filter_map(|e| Some(e.ok()?.path()))
        .filter(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default();
            name.starts_with(&prefix) && name.ends_with(".wav")
        })
        .collect();
    paths.sort();
    let mut spec = None;
    let mut chunks = Vec::with_capacity(paths.len());
    for path in paths {
        let reader = WavReader::open(&path).map_err(io::Error::other)?;
        spec.get_or_insert(reader.spec());
        chunks.push(Chunk {
            samples: u64::from(reader.duration()),
            path,
        });
    }
    Ok((chunks, spec))
}

/// `count` samples of a channel from sample `first`, across its chunks; fewer where the channel ends.
fn samples(chunks: &[Chunk], first: u64, count: u64) -> io::Result<Vec<i16>> {
    let mut out = Vec::with_capacity(count as usize);
    let mut at = 0;
    for chunk in chunks {
        let wanted = first + out.len() as u64;
        if out.len() as u64 == count {
            break;
        }
        if wanted < at + chunk.samples {
            let mut reader: WavReader<BufReader<File>> =
                WavReader::open(&chunk.path).map_err(io::Error::other)?;
            reader.seek((wanted - at) as u32)?;
            let left = (count - out.len() as u64) as usize;
            // A chunk cut short by a crash ends where its samples end.
            out.extend(reader.samples::<i16>().take(left).map_while(Result::ok));
        }
        at += chunk.samples;
    }
    Ok(out)
}

/// The header of a 16-bit PCM WAV of `spec`'s rate and channels with `data` bytes of samples.
fn header(spec: WavSpec, data: u64) -> Vec<u8> {
    let channels = spec.channels;
    let rate = spec.sample_rate;
    let align = channels * BYTES_PER_SAMPLE as u16;
    let data = u32::try_from(data).unwrap_or(u32::MAX);
    let mut h = Vec::with_capacity(HEADER as usize);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&data.saturating_add(HEADER as u32 - 8).to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&1u16.to_le_bytes()); // PCM
    h.extend_from_slice(&channels.to_le_bytes());
    h.extend_from_slice(&rate.to_le_bytes());
    h.extend_from_slice(&(rate * u32::from(align)).to_le_bytes());
    h.extend_from_slice(&align.to_le_bytes());
    h.extend_from_slice(&16u16.to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&data.to_le_bytes());
    h
}
