//! Where speech is in a dictation's audio, and when a hands-free one is over (RF-56). Speech is measured against the
//! room's own noise, not a fixed level: a fan or a game in the background stayed over the old fixed threshold, so the
//! pause after the phrase was never heard and every recording ran to its time limit.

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
/// A hands-free recording ends after this much silence following speech...
const TRAILING_SILENCE: usize = 16_000 * 8 / 10;
/// ...or at this length...
const HANDS_FREE_MAX: usize = 16_000 * 30;
/// ...or here with no speech at all.
const NO_SPEECH: usize = 16_000 * 4;

/// Why a hands-free recording ended, for the log.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    Pause,
    TimeLimit,
    NoSpeech,
}

#[derive(Default)]
pub struct Endpoint {
    total: usize,
    silence: usize,
    speech: usize,
    /// Where the last speech frame ended, in samples since the start.
    speech_end: usize,
    recent: VecDeque<f64>,
}

impl Endpoint {
    /// Takes the next samples; `Some` once a hands-free recording should end.
    pub fn push(&mut self, read: &[i16]) -> Option<End> {
        for frame in read.chunks(FRAME) {
            let rms = (frame.iter().map(|&s| f64::from(s).powi(2)).sum::<f64>()
                / frame.len() as f64)
                .sqrt();
            self.total += frame.len();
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
                self.speech_end = self.total;
            } else {
                self.silence += frame.len();
            }
        }
        let heard = self.heard_speech();
        if heard && self.silence >= TRAILING_SILENCE {
            Some(End::Pause)
        } else if heard && self.total >= HANDS_FREE_MAX {
            Some(End::TimeLimit)
        } else if !heard && self.total >= NO_SPEECH {
            Some(End::NoSpeech)
        } else {
            None
        }
    }

    fn heard_speech(&self) -> bool {
        self.speech >= MIN_SPEECH
    }

    pub fn speech_end(&self) -> usize {
        self.speech_end
    }

    /// Samples since the start.
    pub fn total(&self) -> usize {
        self.total
    }
}
