//! The final transcription (RF-30): each channel's chunks joined into FLAC pieces of at most `PIECE_MS` and
//! transcribed once, its result kept beside the recording so a retry never pays twice (RNF-18). The turns go to
//! the meetings store (`utterances`); the transcript stays only on the PC (RF-32).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use hound::{WavReader, WavSpec};

use super::flac;
use super::manifest;
use super::model::{ME, MIC, OTHERS, speaker_label};
use super::recorder::Channel;
use crate::ports::PortError;
use crate::ports::transcription::{Transcriber, Utterance};

/// Deepgram refuses a whole long meeting in one request (413 Payload Too Large): a channel is sent in pieces of
/// about this long, each its own request, and their answers are stitched back at the piece's offset.
const PIECE_MS: f64 = 25.0 * 60.0 * 1000.0;

/// One turn before it is numbered, in Meeting Transcriber's terms.
#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    /// From the start of the recording.
    pub start_ms: u64,
    pub end_ms: u64,
    pub channel: u8,
    /// `ch0:speaker_1`; the user is `model::ME`.
    pub speaker: String,
    pub text: String,
    /// RF-29: maybe said in another meeting held at the same time.
    pub doubtful: bool,
}

/// What Deepgram heard on one channel: from the cache, or transcribed now and cached.
pub async fn heard(
    dir: &Path,
    channel: Channel,
    transcriber: &dyn Transcriber,
    language: Option<&str>,
) -> Result<Vec<Utterance>, PortError> {
    if let Some(utterances) = cached(dir, channel) {
        return Ok(utterances);
    }
    let utterances = transcribe(dir, channel, transcriber, language)
        .await?
        .unwrap_or_default();
    keep(dir, channel, &utterances)?;
    Ok(utterances)
}

/// Sends the channel's audio to Deepgram, paying for it, without looking at the cache; `None` if the channel
/// recorded nothing (or its audio is gone). A piece already answered in a try that failed later isn't sent again.
pub async fn transcribe(
    dir: &Path,
    channel: Channel,
    transcriber: &dyn Transcriber,
    language: Option<&str>,
) -> Result<Option<Vec<Utterance>>, PortError> {
    let pieces = {
        let dir = dir.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || pieces(&dir, channel))
            .await
            .map_err(|e| PortError::Failed(e.to_string()))?
            .map_err(disk)?
    };
    let (mut heard, mut voices, mut any) = (Vec::new(), 0, false);
    for (n, piece) in pieces.iter().enumerate() {
        let Some(part) = transcribe_piece(dir, channel, n, piece, transcriber, language).await?
        else {
            continue;
        };
        any = true;
        // Deepgram numbers the voices per request: each piece's are new ones, never silently merged with the
        // earlier pieces'; the person tells them apart in Who is who.
        let first = voices;
        heard.extend(part.into_iter().map(|u| {
            let speaker = u.speaker.map(|s| first + s);
            voices = voices.max(speaker.map_or(0, |s| s + 1));
            Utterance {
                start_ms: u.start_ms + piece.offset_ms,
                end_ms: u.end_ms + piece.offset_ms,
                speaker,
                text: u.text,
            }
        }));
    }
    for n in 0..pieces.len() {
        let _ = fs::remove_file(piece_cache(dir, channel, n));
    }
    Ok(any.then_some(heard))
}

/// One piece's answer, as Deepgram gave it: from its cache, or uploaded now and cached until the channel is done.
async fn transcribe_piece(
    dir: &Path,
    channel: Channel,
    n: usize,
    piece: &Piece,
    transcriber: &dyn Transcriber,
    language: Option<&str>,
) -> Result<Option<Vec<Utterance>>, PortError> {
    let cache = piece_cache(dir, channel, n);
    if let Some(utterances) = fs::read(&cache)
        .ok()
        .and_then(|json| serde_json::from_slice(&json).ok())
    {
        return Ok(Some(utterances));
    }
    let path = dir.join(format!("{}.upload-{n}.flac", channel.name()));
    let written = {
        let (path, piece) = (path.clone(), piece.clone());
        tauri::async_runtime::spawn_blocking(move || {
            flac::write(
                &path,
                usize::from(piece.spec.channels),
                piece.spec.sample_rate as usize,
                samples(piece.chunks),
            )
        })
        .await
        .map_err(|e| PortError::Failed(e.to_string()))?
        .map_err(disk)?
    };
    if written == 0 {
        fs::remove_file(&path).map_err(disk)?;
        return Ok(None);
    }
    let heard = transcriber
        .transcribe(&path, channel == Channel::App, language)
        .await;
    // Made again for each try: only the chunks are kept.
    if let Err(e) = fs::remove_file(&path) {
        log::warn!("a meeting channel's piece not removed: {:?}", e.kind());
    }
    let heard = heard?;
    let json = serde_json::to_vec(&heard).expect("utterances always serialize");
    manifest::write_whole(&cache, &json).map_err(disk)?;
    Ok(Some(heard))
}

/// A piece's answer, kept only until the whole channel is answered (`app.upload-2.json`).
fn piece_cache(dir: &Path, channel: Channel, n: usize) -> PathBuf {
    dir.join(format!("{}.upload-{n}.json", channel.name()))
}

/// Keeps Deepgram's answer beside the recording, so it is never paid for again by mistake.
pub fn keep(dir: &Path, channel: Channel, utterances: &[Utterance]) -> Result<(), PortError> {
    let json = serde_json::to_vec(utterances).expect("utterances always serialize");
    // All or nothing: a truncated cache would be read as no cache and paid for again.
    manifest::write_whole(&cache(dir, channel), &json).map_err(disk)
}

/// The channel's Deepgram result kept beside the recording, if there is one.
pub fn cached(dir: &Path, channel: Channel) -> Option<Vec<Utterance>> {
    serde_json::from_slice(&fs::read(cache(dir, channel)).ok()?).ok()
}

/// RF-29: how loud the channel was between `from_ms` and `to_ms` (mean square), read a chunk at a time, each
/// at its own rate; 0 where nothing was recorded.
pub fn level(dir: &Path, channel: Channel, from_ms: u64, to_ms: u64) -> f64 {
    let (mut at_ms, mut square, mut count) = (0.0, 0.0, 0u64);
    for chunk in chunks(dir, channel).unwrap_or_default() {
        let Some(reader) = open(&chunk) else { continue };
        let per_ms = f64::from(reader.spec().sample_rate) / 1000.0;
        let length_ms = f64::from(reader.duration()) / per_ms;
        let (from, to) = (from_ms as f64 - at_ms, to_ms as f64 - at_ms);
        at_ms += length_ms;
        if to <= 0.0 {
            break;
        }
        if from >= length_ms {
            continue;
        }
        let skip = (from.max(0.0) * per_ms) as usize;
        let take = ((to * per_ms) as usize).saturating_sub(skip);
        for sample in reader
            .into_samples::<i16>()
            .skip(skip)
            .take(take)
            .map_while(Result::ok)
        {
            square += f64::from(sample).powi(2);
            count += 1;
        }
    }
    if count == 0 {
        0.0
    } else {
        square / count as f64
    }
}

/// Where a channel's Deepgram result is kept; both there means the meeting is transcribed.
pub fn cache(dir: &Path, channel: Channel) -> PathBuf {
    dir.join(format!("{}.json", channel.name()))
}

/// Both channels as one conversation, in time order.
pub fn lines(app: &[Utterance], mic: &[Utterance]) -> Vec<Line> {
    let line = |u: &Utterance, channel: u8, speaker: String| Line {
        start_ms: u.start_ms,
        end_ms: u.end_ms,
        channel,
        speaker,
        text: u.text.clone(),
        doubtful: false,
    };
    let mut lines: Vec<Line> = app
        .iter()
        .map(|u| line(u, OTHERS, speaker_label(OTHERS, u.speaker.unwrap_or(0))))
        .chain(mic.iter().map(|u| line(u, MIC, ME.into())))
        .collect();
    lines.sort_by_key(|l| l.start_ms);
    lines
}

/// `[hh:mm:ss] speaker: text`, with `(?)` on the doubtful lines.
pub fn render(lines: &[Line]) -> String {
    lines
        .iter()
        .map(|l| {
            let doubt = if l.doubtful { " (?)" } else { "" };
            format!("[{}] {}: {}{doubt}\n", clock(l.start_ms), l.speaker, l.text)
        })
        .collect()
}

/// `hh:mm:ss`.
pub fn clock(ms: u64) -> String {
    let s = ms / 1000;
    format!("{:02}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
}

pub fn disk(e: io::Error) -> PortError {
    PortError::Failed(format!("disk: {e}"))
}

/// Consecutive chunks of one format sent as one request, `offset_ms` from the start of the recording.
#[derive(Clone)]
struct Piece {
    chunks: Vec<PathBuf>,
    spec: WavSpec,
    offset_ms: u64,
}

/// The channel's readable chunks in pieces of `PIECE_MS` at most; a new format (the rate changed) starts a new
/// piece too, so each is read at its own rate. Empty if the channel recorded nothing.
fn pieces(dir: &Path, channel: Channel) -> io::Result<Vec<Piece>> {
    let (mut pieces, mut at_ms, mut piece_start) = (Vec::<Piece>::new(), 0.0, 0.0);
    for chunk in chunks(dir, channel)? {
        let Some(reader) = open(&chunk) else { continue };
        let spec = reader.spec();
        let length_ms = f64::from(reader.duration()) * 1000.0 / f64::from(spec.sample_rate.max(1));
        match pieces.last_mut() {
            Some(piece) if piece.spec == spec && at_ms - piece_start < PIECE_MS => {
                piece.chunks.push(chunk)
            }
            _ => {
                piece_start = at_ms;
                pieces.push(Piece {
                    chunks: vec![chunk],
                    spec,
                    offset_ms: at_ms.round() as u64,
                });
            }
        }
        at_ms += length_ms;
    }
    Ok(pieces)
}

/// The chunks' samples, read a chunk at a time so a long meeting never sits whole in memory.
fn samples(chunks: Vec<PathBuf>) -> impl Iterator<Item = i16> {
    chunks
        .into_iter()
        .filter_map(|chunk| open(&chunk))
        .flat_map(|reader| reader.into_samples::<i16>().map_while(Result::ok))
}

/// A channel's chunk files, in order.
fn chunks(dir: &Path, channel: Channel) -> io::Result<Vec<PathBuf>> {
    let prefix = format!("{}-", channel.name());
    let mut chunks: Vec<_> = fs::read_dir(dir)?
        .filter_map(|e| Some(e.ok()?.path()))
        .filter(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default();
            name.starts_with(&prefix) && name.ends_with(".wav")
        })
        .collect();
    // By number: past `-9999` the names grow a digit, and `app-10000` sorts before `app-2000` as text.
    chunks.sort_by_key(|p| (p.as_os_str().len(), p.clone()));
    Ok(chunks)
}

/// A chunk cut short (Nexus killed, disk full) gives what it holds; one that can't be read at all is skipped
/// instead of failing the meeting.
fn open(chunk: &Path) -> Option<WavReader<io::BufReader<fs::File>>> {
    match WavReader::open(chunk) {
        Ok(reader) => Some(reader),
        Err(e) => {
            let name = chunk.file_name().unwrap_or_default().to_string_lossy();
            log::warn!("meeting chunk {name} skipped, unreadable: {e}");
            None
        }
    }
}
