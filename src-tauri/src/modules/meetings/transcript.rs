//! The final transcription (RF-30): each channel's chunks joined into one WAV and transcribed
//! once, its result kept beside the recording so a retry never pays twice (RNF-18). The turns go to
//! the meetings store (`utterances`); the transcript stays only on the PC (RF-32).

use std::fs;
use std::io::{self, Cursor};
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
        Some(wav) => Ok(Some(
            transcriber
                .transcribe(wav, channel == Channel::App, language)
                .await?,
        )),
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

/// The channel's chunks in order, as one WAV in memory; `None` if the channel recorded nothing.
fn join_chunks(dir: &Path, channel: Channel) -> io::Result<Option<Vec<u8>>> {
    samples(dir, channel)?
        .map(|(spec, samples)| wav(spec, &samples))
        .transpose()
}

/// The channel's samples, chunk after chunk; `None` if the channel recorded nothing.
pub fn samples(dir: &Path, channel: Channel) -> io::Result<Option<(WavSpec, Vec<i16>)>> {
    let prefix = format!("{}-", channel.name());
    let mut chunks: Vec<_> = fs::read_dir(dir)?
        .filter_map(|e| Some(e.ok()?.path()))
        .filter(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default();
            name.starts_with(&prefix) && name.ends_with(".wav")
        })
        .collect();
    chunks.sort();
    let mut spec = None;
    let mut samples: Vec<i16> = Vec::new();
    for chunk in chunks {
        let mut reader = WavReader::open(chunk).map_err(io::Error::other)?;
        spec.get_or_insert(reader.spec());
        for sample in reader.samples::<i16>() {
            samples.push(sample.map_err(io::Error::other)?);
        }
    }
    Ok(spec
        .filter(|_| !samples.is_empty())
        .map(|spec| (spec, samples)))
}

/// One WAV file in memory.
pub fn wav(spec: WavSpec, samples: &[i16]) -> io::Result<Vec<u8>> {
    let mut out = Cursor::new(Vec::new());
    let mut writer = WavWriter::new(&mut out, spec).map_err(io::Error::other)?;
    for &sample in samples {
        writer.write_sample(sample).map_err(io::Error::other)?;
    }
    writer.finalize().map_err(io::Error::other)?;
    Ok(out.into_inner())
}
