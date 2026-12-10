//! The audio a test run records (RNF-07): tones made here instead of the PC's microphone and programs, so a
//! recording made while the test MCP is on captures nothing real and its meters still move.

use std::f32::consts::TAU;
use std::thread;
use std::time::Duration;

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream};

const RATE: u32 = 16_000;
const BLOCK: Duration = Duration::from_millis(100);

pub struct ToneCapture;

impl AudioCapture for ToneCapture {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        let tone = match source {
            // "Me" talks in bursts, so the mic meter rises and falls.
            AudioSource::Microphone(_) => Tone {
                hz: 220.0,
                amplitude: 0.25,
                bursts: true,
                at: 0,
            },
            AudioSource::Process(_) | AudioSource::System => Tone {
                hz: 440.0,
                amplitude: 0.12,
                bursts: false,
                at: 0,
            },
        };
        Ok(Box::new(tone))
    }
}

struct Tone {
    hz: f32,
    amplitude: f32,
    bursts: bool,
    /// Samples made so far, so the wave goes on where the last block ended.
    at: u64,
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
                // 1.5 s on, 0.5 s off.
                let on = !self.bursts || n % (2 * RATE as u64) < (3 * RATE as u64) / 2;
                // Whole-hertz tones repeat every second: the phase stays exact however long it records.
                let t = (n % RATE as u64) as f32 / RATE as f32;
                let value = if on {
                    (TAU * self.hz * t).sin() * self.amplitude
                } else {
                    0.0
                };
                (value * f32::from(i16::MAX)) as i16
            })
            .collect();
        self.at += count;
        Ok(samples)
    }
}
