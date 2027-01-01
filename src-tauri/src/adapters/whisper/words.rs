//! What a learner said, word by word, with how sure the decoder is of each and how often they stopped. Whisper's own word
//! times miss two pauses in three; loudness finds them.

use std::ops::Range;

use super::model::WhisperModel;
use super::{FRAME, Loaded, SILENCE, failed, language_known, params, phrase};
use crate::ports::PortError;
use crate::ports::speech::{Heard, Word};

/// The large models are almost twice as fast with these as with the four of a dictation.
const THREADS: usize = 8;
/// The encoder takes 30 s, with the silence kept around the speech.
const LONGEST: usize = 28 * SECOND;
const SECOND: usize = 16_000;
/// Frames (20 ms) of silence inside what was said that count as a pause: half a second.
const PAUSE: usize = 25;
/// A sound shorter than this, a click, does not break a pause: 60 ms, and the frame at each side that averaging adds.
const SOUND: usize = 5;
/// Languages written with no space between words: there each character, or group of them, is one.
const UNSPACED: &[&str] = &["zh", "yue", "ja", "th", "lo", "my"];

pub(super) fn hear(
    Loaded { state, end, .. }: &mut Loaded,
    model: WhisperModel,
    samples: &[f32],
    language: &str,
    prompt: Option<&str>,
    progress: &dyn Fn(u8),
) -> Result<Heard, PortError> {
    let tag = language.to_lowercase();
    let primary = tag.split('-').next().unwrap_or_default();
    let known = if language_known(primary) {
        primary
    } else {
        "auto"
    };
    let speech = spoken(samples);
    let mut words = Vec::new();
    // Asked about a recording nobody speaks in, Whisper makes something up.
    let pieces = match speech.is_empty() {
        true => Vec::new(),
        false => pieces(samples.len(), &speech),
    };
    let long = pieces.len() > 1;
    for piece in pieces {
        if long {
            progress((piece.start * 100 / samples.len()) as u8);
        }
        let audio = phrase(&samples[piece]);
        let mut params = params(known, audio.len(), THREADS);
        if let Some(prompt) = prompt {
            params.set_initial_prompt(prompt);
        }
        state.full(params, &audio).map_err(failed)?;
        let mut tokens = Vec::new();
        for segment in state.as_iter() {
            for token in (0..segment.n_tokens()).filter_map(|at| segment.get_token(at)) {
                if token.token_id() < *end {
                    let bytes = token.to_bytes().map_err(failed)?;
                    tokens.push((bytes.to_vec(), token.token_probability()));
                }
            }
        }
        words.extend(joined(&tokens, !UNSPACED.contains(&primary)));
    }
    let traditional = ["hant", "tw", "hk", "mo"];
    if primary == "zh" && !tag.split('-').any(|part| traditional.contains(&part)) {
        for word in &mut words {
            word.word = simplified(&word.word);
        }
    }
    let text: String = words.iter().map(|word| word.word.as_str()).collect();
    let said = speech.first().map_or(0, |first| first.start)..speech.last().map_or(0, |l| l.end);
    Ok(Heard {
        model: model.name(),
        text: text.trim().to_string(),
        words,
        pauses: speech
            .windows(2)
            .filter(|pair| pair[1].start - pair[0].end >= PAUSE)
            .count() as u32,
        seconds: (said.len() * FRAME) as f64 / SECOND as f64,
    })
}

/// Where someone speaks, in frames: what is over the room's own noise, taken from the quietest tenth of the recording.
fn spoken(samples: &[f32]) -> Vec<Range<usize>> {
    let loudness: Vec<f32> = samples
        .chunks(FRAME)
        .map(|frame| frame.iter().map(|s| s * s).sum::<f32>() / frame.len() as f32)
        .collect();
    let loudness: Vec<f32> = (0..loudness.len())
        .map(|at| {
            let near = &loudness[at.saturating_sub(1)..(at + 2).min(loudness.len())];
            near.iter().sum::<f32>() / near.len() as f32
        })
        .collect();
    let mut sorted = loudness.clone();
    sorted.sort_by(f32::total_cmp);
    let (Some(&loudest), Some(&room)) = (sorted.last(), sorted.get(sorted.len() / 10)) else {
        return Vec::new();
    };
    // The same all along, a fan or nothing at all: a voice over a loud fan is some twenty times the room.
    if loudest <= room * 4.0 {
        return Vec::new();
    }
    // Never under -30 dB of the loudest, in a silent room, nor over a third of it, with nobody quiet.
    let speech = (room * 1.6).max(loudest * SILENCE).min(loudest / 3.0);
    let mut spans: Vec<Range<usize>> = Vec::new();
    for at in (0..loudness.len()).filter(|&at| loudness[at] > speech) {
        match spans.last_mut() {
            Some(span) if span.end == at => span.end += 1,
            _ => spans.push(at..at + 1),
        }
    }
    spans.retain(|span| span.len() >= SOUND);
    spans
}

/// The recording in pieces Whisper takes, in samples, each cut in the middle of the longest silence of its second half,
/// so that no word is.
fn pieces(samples: usize, speech: &[Range<usize>]) -> Vec<Range<usize>> {
    let mut pieces = Vec::new();
    let mut start = 0;
    while samples - start > LONGEST {
        let half = (start + LONGEST / 2) / FRAME..(start + LONGEST) / FRAME;
        let cut = speech
            .windows(2)
            .map(|pair| pair[0].end.max(half.start)..pair[1].start.min(half.end))
            .max_by_key(ExactSizeIterator::len)
            .filter(|silence| !silence.is_empty())
            .map_or(half.end, |silence| (silence.start + silence.end) / 2);
        pieces.push(start..cut * FRAME);
        start = cut * FRAME;
    }
    pieces.push(start..samples);
    pieces
}

/// Tokens joined into words, by bytes: a character may be split between two. A word is as sure as its tokens on average.
fn joined(tokens: &[(Vec<u8>, f32)], spaced: bool) -> Vec<Word> {
    let mut words: Vec<(String, Vec<f32>)> = Vec::new();
    let (mut bytes, mut sure) = (Vec::new(), Vec::new());
    for (at, (token, probability)) in tokens.iter().enumerate() {
        bytes.extend(token);
        sure.push(*probability);
        let last = at + 1 == tokens.len();
        let text = match std::str::from_utf8(&bytes) {
            Ok(text) => text.to_string(),
            // The rest of its last character is in the next token.
            Err(e) if e.error_len().is_none() && !last => continue,
            Err(_) => String::from_utf8_lossy(&bytes).into_owned(),
        };
        bytes.clear();
        let starts = match spaced {
            true => text.starts_with(' '),
            false => text.chars().any(char::is_alphanumeric),
        };
        match words.last_mut() {
            Some((word, probabilities)) if !starts => {
                word.push_str(&text);
                probabilities.append(&mut sure);
            }
            _ => words.push((text, std::mem::take(&mut sure))),
        }
    }
    words
        .into_iter()
        .map(|(word, sure)| Word {
            word,
            // Rounding may leave it a hair over.
            probability: (sure.iter().sum::<f32>() / sure.len() as f32).min(1.0),
        })
        .collect()
}

/// Whisper writes some characters as in Taiwan. Windows knows each one's simplified form.
#[cfg(windows)]
fn simplified(text: &str) -> String {
    use windows::Win32::Foundation::LPARAM;
    use windows::Win32::Globalization::{LCMAP_SIMPLIFIED_CHINESE, LCMapStringEx};
    use windows::core::w;

    let from: Vec<u16> = text.encode_utf16().collect();
    // One character for one.
    let mut to = vec![0; from.len()];
    let written = unsafe {
        LCMapStringEx(
            w!("zh-CN"),
            LCMAP_SIMPLIFIED_CHINESE,
            &from,
            Some(&mut to),
            None,
            None,
            LPARAM(0),
        )
    };
    match written {
        0 => text.to_string(),
        _ => String::from_utf16_lossy(&to),
    }
}

#[cfg(not(windows))]
fn simplified(text: &str) -> String {
    text.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Seconds of sound and of silence by turns, over a room this loud.
    fn recording(turns: &[f32], room: f32) -> Vec<f32> {
        let mut noise = 1u32;
        let mut samples = Vec::new();
        for (turn, seconds) in turns.iter().enumerate() {
            for at in 0..(seconds * SECOND as f32) as usize {
                noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let hiss = (noise >> 16) as f32 / 32_768.0 - 1.0;
                let tone = (at as f32 * 0.09).sin() * if turn % 2 == 0 { 0.3 } else { 0.0 };
                samples.push(tone + hiss * room);
            }
        }
        samples
    }

    /// RF-35: a learner's pauses are counted alone and with a fan, and a click does not hide one.
    #[test]
    fn a_pause_is_half_a_second_of_silence_inside_what_was_said() {
        for room in [0.0, 0.05] {
            let samples = recording(&[1.0, 0.3, 0.8, 0.6, 1.0, 0.5, 0.02, 0.5, 1.0], room);
            let speech = spoken(&samples);
            let gaps: Vec<_> = speech.windows(2).map(|p| p[1].start - p[0].end).collect();
            assert_eq!(
                gaps.iter().filter(|&&gap| gap >= PAUSE).count(),
                2,
                "{gaps:?}"
            );
            let said = (speech.last().unwrap().end - speech[0].start) * FRAME;
            assert!(said.abs_diff(samples.len()) < SECOND / 10);
            assert!(spoken(&recording(&[0.0, 3.0], room)).is_empty());
        }
    }

    /// RF-35: a long recording is cut where nobody speaks.
    #[test]
    fn a_long_recording_is_cut_in_its_silences() {
        let turns: Vec<f32> = [6.0, 0.4].repeat(12);
        let samples = recording(&turns, 0.0);
        let speech = spoken(&samples);
        let pieces = pieces(samples.len(), &speech);
        assert!(pieces.len() >= 3);
        for piece in &pieces {
            assert!(piece.len() <= LONGEST);
            let cut = piece.end / FRAME;
            assert!(!speech.iter().any(|span| span.contains(&cut)), "{cut}");
        }
    }

    /// RF-35: whole characters and words, each with its probability, out of tokens that split them.
    #[test]
    fn tokens_join_into_words() {
        let tokens = |parts: &[(&[u8], f32)]| -> Vec<(Vec<u8>, f32)> {
            parts.iter().map(|(b, p)| (b.to_vec(), *p)).collect()
        };
        let word = |word: &str, probability| Word {
            word: word.into(),
            probability,
        };
        let (d, rest) = " дом".as_bytes().split_at(2);
        let russian = tokens(&[
            (" Мой".as_bytes(), 0.5),
            (d, 0.25),
            (rest, 0.75),
            (b".", 0.5),
        ]);
        assert_eq!(
            joined(&russian, true),
            [word(" Мой", 0.5), word(" дом.", 0.5)]
        );
        let chinese = tokens(&[
            ("昨天".as_bytes(), 0.5),
            ("我".as_bytes(), 1.0),
            ("。".as_bytes(), 0.5),
        ]);
        assert_eq!(
            joined(&chinese, false),
            [word("昨天", 0.5), word("我。", 0.75)]
        );
    }

    #[cfg(windows)]
    #[test]
    fn chinese_is_simplified() {
        assert_eq!(simplified("我們學習漢語。"), "我们学习汉语。");
    }
}
