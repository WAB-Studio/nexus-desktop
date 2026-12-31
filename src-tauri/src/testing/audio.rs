//! The audio a test run records (RNF-07): tones made here instead of the PC's microphone and programs, so a
//! recording made while the test MCP is on captures nothing real, and its meters move as they would with voices.

use std::f32::consts::TAU;
use std::thread;
use std::time::Duration;

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream};

const RATE: u32 = 16_000;
const BLOCK: Duration = Duration::from_millis(50);
/// A "syllable": every one has its own loudness, so the meters keep moving (R5-07).
const SYLLABLE: u64 = RATE as u64 / 5;

pub struct ToneCapture;

impl AudioCapture for ToneCapture {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        let tone = match source {
            // "Me" talks in short phrases.
            AudioSource::Microphone(_) => Tone {
                hz: 220.0,
                phrase: 2 * RATE as u64,
                pause: RATE as u64 / 2,
                seed: 7,
                at: 0,
            },
            AudioSource::Process(_) | AudioSource::System | AudioSource::Tab(_) => Tone {
                hz: 440.0,
                phrase: 4 * RATE as u64,
                pause: RATE as u64,
                seed: 13,
                at: 0,
            },
        };
        Ok(Box::new(tone))
    }
}

/// Speech-like: phrases of syllables of varying loudness (about -32 to -6 dBFS), with silences between phrases.
struct Tone {
    hz: f32,
    /// Samples of sound, then of silence.
    phrase: u64,
    pause: u64,
    /// Makes the two channels' loudness differ.
    seed: u64,
    /// Samples made so far, so the wave goes on where the last block ended.
    at: u64,
}

impl Tone {
    fn amplitude(&self, n: u64) -> f32 {
        if n % (self.phrase + self.pause) >= self.phrase {
            return 0.0;
        }
        // A cheap fixed hash of the syllable: the same test run sounds the same every time.
        let syllable = (n / SYLLABLE).wrapping_add(self.seed);
        let hash = syllable.wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 56;
        let loudness = 0.025 + 0.475 * (hash as f32 / 255.0);
        // Each syllable swells and fades, as a voice does.
        let within = (n % SYLLABLE) as f32 / SYLLABLE as f32;
        loudness * (std::f32::consts::PI * within).sin()
    }
}

impl AudioStream for Tone {
    fn sample_rate(&self) -> u32 {
        RATE
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        thread::sleep(BLOCK);
        let count = (RATE as u128 * BLOCK.as_millis() / 1000) as u64;
        let samples = (self.at..self.at + count)
            .map(|n| {
                // Whole-hertz tones repeat every second: the phase stays exact however long it records.
                let t = (n % RATE as u64) as f32 / RATE as f32;
                let value = (TAU * self.hz * t).sin() * self.amplitude(n);
                (value * f32::from(i16::MAX)) as i16
            })
            .collect();
        self.at += count;
        Ok(samples)
    }
}
