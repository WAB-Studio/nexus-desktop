//! The final transcription (RF-30): each channel's chunks joined into one WAV and transcribed
//! once, its result kept beside the recording so a retry never pays twice (RNF-18). The turns go to
//! the meetings store (`utterances`); the transcript stays only on the PC (RF-32).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use hound::{WavReader, WavSpec, WavWriter};

use super::manifest;
use super::model::{ME, MIC, OTHERS, speaker_label};
use super::recorder::Channel;
use crate::ports::PortError;
use crate::ports::transcription::{Transcriber, Utterance};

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
    let cache = cache(dir, channel);
    if let Ok(bytes) = fs::read(&cache)
        && let Ok(utterances) = serde_json::from_slice(&bytes)
    {
        return Ok(utterances);
    }
    let utterances = transcribe(dir, channel, transcriber, language)
        .await?
        .unwrap_or_default();
    keep(dir, channel, &utterances)?;
    Ok(utterances)
}

/// Sends the channel's audio to Deepgram, paying for it, without looking at the cache; `None` if the channel
/// recorded nothing (or its audio is gone).
pub async fn transcribe(
    dir: &Path,
    channel: Channel,
    transcriber: &dyn Transcriber,
    language: Option<&str>,
) -> Result<Option<Vec<Utterance>>, PortError> {
    let joined = {
        let dir = dir.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || join_chunks(&dir, channel))
            .await
            .map_err(|e| PortError::Failed(e.to_string()))?
            .map_err(disk)?
    };
    match joined {
        Some(wav) => {
            let heard = transcriber
                .transcribe(&wav, channel == Channel::App, language)
                .await;
            // Made again for each try: only the chunks are kept.
            if let Err(e) = fs::remove_file(&wav) {
                log::warn!("a joined meeting channel not removed: {:?}", e.kind());
            }
            Ok(Some(heard?))
        }
        None => Ok(None),
    }
}

/// Keeps Deepgram's answer beside the recording, so it is never paid for again by mistake.
pub fn keep(dir: &Path, channel: Channel, utterances: &[Utterance]) -> Result<(), PortError> {
    let json = serde_json::to_vec(utterances).expect("utterances always serialize");
    // All or nothing: a truncated cache would be read as no cache and paid for again.
    manifest::write_whole(&cache(dir, channel), &json).map_err(disk)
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

/// The channel's chunks in order, joined into one WAV file beside them (`app.upload.wav`), a chunk at a time so a
/// long meeting never sits whole in memory; `None` if the channel recorded nothing.
fn join_chunks(dir: &Path, channel: Channel) -> io::Result<Option<PathBuf>> {
    let (Some(spec), samples) = stream(dir, channel)? else {
        return Ok(None);
    };
    let path = dir.join(format!("{}.upload.wav", channel.name()));
    let mut writer = WavWriter::create(&path, spec).map_err(io::Error::other)?;
    for sample in samples {
        writer.write_sample(sample).map_err(io::Error::other)?;
    }
    let empty = writer.len() == 0;
    writer.finalize().map_err(io::Error::other)?;
    if empty {
        fs::remove_file(&path)?;
        return Ok(None);
    }
    Ok(Some(path))
}

/// The channel's format and its samples, read a chunk at a time; no format if it recorded nothing.
fn stream(
    dir: &Path,
    channel: Channel,
) -> io::Result<(Option<WavSpec>, impl Iterator<Item = i16>)> {
    let chunks = chunks(dir, channel)?;
    let spec = chunks
        .iter()
        .find_map(|chunk| open(chunk))
        .map(|r| r.spec());
    let samples = chunks
        .into_iter()
        .filter_map(|chunk| open(&chunk))
        .flat_map(|reader| reader.into_samples::<i16>().map_while(Result::ok));
    Ok((spec, samples))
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
