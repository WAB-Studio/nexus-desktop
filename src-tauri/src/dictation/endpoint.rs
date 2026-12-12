//! Where speech is by loudness, for a hands-free dictation on the local fallback (RF-56), when Deepgram can't say.
//! Speech is measured against the room's own noise, not a fixed level: a fan in the background stayed over a fixed
//! threshold. Loud game audio still reads as speech here; Deepgram's end of speech doesn't have that problem.

use std::collections::VecDeque;

/// 20 ms at 16 kHz: loudness is judged per frame.
const FRAME: usize = 320;
/// The noise floor is the quietest frame of the last 2 s: in speech there is always a quieter gap within that.
const FLOOR_FRAMES: usize = 100;
/// A frame this many times louder (RMS) than the floor is speech (about +10 dB)...
const OVER_FLOOR: f64 = 3.0;
/// ...and never quieter than this (about -44 dBFS), so a silent room doesn't turn breathing into speech.
const SPEECH_RMS: f64 = 200.0;
/// A frame this quiet is a device's digital silence, not the room: it never lowers the floor.
const DIGITAL_SILENCE: f64 = 1.0;
/// Speech counts once this much of it was heard: a click or the tail of "Hey Nexus" doesn't start the countdown.
const MIN_SPEECH: usize = 16_000 / 5;
/// The phrase is over after this much silence following speech.
const TRAILING_SILENCE: usize = 16_000 * 8 / 10;

#[derive(Default)]
pub struct Endpoint {
    silence: usize,
    speech: usize,
    recent: VecDeque<f64>,
}

impl Endpoint {
    pub fn push(&mut self, read: &[i16]) {
        for frame in read.chunks(FRAME) {
            let rms = (frame.iter().map(|&s| f64::from(s).powi(2)).sum::<f64>()
                / frame.len() as f64)
                .sqrt();
            if rms > DIGITAL_SILENCE {
                if self.recent.len() == FLOOR_FRAMES {
                    self.recent.pop_front();
                }
                self.recent.push_back(rms);
            }
            let floor = self.recent.iter().copied().fold(f64::INFINITY, f64::min);
            if rms >= (floor * OVER_FLOOR).max(SPEECH_RMS) {
                self.speech += frame.len();
                self.silence = 0;
            } else {
                self.silence += frame.len();
            }
        }
    }

    pub fn heard_speech(&self) -> bool {
        self.speech >= MIN_SPEECH
    }

    /// A pause after speech.
    pub fn paused(&self) -> bool {
        self.heard_speech() && self.silence >= TRAILING_SILENCE
    }
}
