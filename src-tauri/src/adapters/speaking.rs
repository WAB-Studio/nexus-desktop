//! What the app's two voices say, Qwen's and Piper's (RF-35), and the sound of it: FLAC of several turns, one after the other.

use std::io::Cursor;

use serde::Deserialize;

use crate::modules::meetings::flac;
use crate::ports::PortError;

/// Between two people's turns: enough to hear that someone else speaks.
const TURN_PAUSE_SECONDS: f64 = 0.4;

/// What one person says, for Qwen (`app/shared/speech.ts`).
#[derive(Debug, Clone, Deserialize)]
pub struct QwenTurn {
    pub voice: String,
    /// The SHA-256 of the clip that voice is cloned from.
    pub clip: String,
    pub text: String,
    /// BCP-47.
    pub language: String,
    /// `None`: the model's own.
    pub temperature: Option<f32>,
}

/// The same for Piper.
#[derive(Debug, Clone, Deserialize)]
pub struct PiperTurn {
    pub voice: String,
    /// Each sentence's phoneme ids.
    pub sentences: Vec<Vec<i64>>,
}

/// Samples from -1 to 1, so many a second.
#[derive(Debug, Clone, Default)]
pub struct Clip {
    pub rate: usize,
    pub samples: Vec<f32>,
}

/// The turns one after the other, in FLAC.
pub fn sound(turns: Vec<Clip>) -> Result<Vec<u8>, PortError> {
    let Clip { rate, samples } = joined(turns);
    let samples = samples.into_iter().map(|s| (s * 32_767.0) as i16);
    let mut sound = Cursor::new(Vec::new());
    flac::encode(&mut sound, 1, rate, samples).map_err(|e| PortError::Failed(e.to_string()))?;
    Ok(sound.into_inner())
}

/// Letters, digits, `_` and `-`: it can name a file.
pub(super) fn safe(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || "_-".contains(c))
}

/// A sentence at full loudness, whatever the voice's own.
pub(super) fn loud(mut samples: Vec<f32>) -> Vec<f32> {
    let loudest = samples.iter().fold(0.0f32, |most, s| most.max(s.abs()));
    if loudest > 1e-8 {
        samples.iter_mut().for_each(|s| *s /= loudest);
    }
    samples
}

/// The turns one after the other, at the rate of the first one.
fn joined(turns: Vec<Clip>) -> Clip {
    let rate = turns.first().map_or(0, |turn| turn.rate);
    let pause = vec![0.0; (rate as f64 * TURN_PAUSE_SECONDS) as usize];
    let turns: Vec<_> = turns.into_iter().map(|turn| at_rate(turn, rate)).collect();
    Clip {
        rate,
        samples: turns.join(&pause[..]),
    }
}

/// The same sound with `to` samples a second, each on the line between its two neighbours.
fn at_rate(Clip { rate, samples }: Clip, to: usize) -> Vec<f32> {
    if rate == to || samples.is_empty() {
        return samples;
    }
    let step = rate as f64 / to as f64;
    (0..(samples.len() as f64 / step).ceil() as usize)
        .map(|n| {
            let at = n as f64 * step;
            let (left, part) = (at as usize, at.fract() as f32);
            let right = (left + 1).min(samples.len() - 1);
            samples[left] * (1.0 - part) + samples[right] * part
        })
        .collect()
}
