//! RF-30: live captions while a meeting records, only to look at (the final transcription comes
//! from the files). Both channels go interleaved over one stream, so the live transcript tells me from the
//! others (RF-44), and it runs only while the recording does: the stream ends with the recording.

use std::collections::VecDeque;
use std::fmt::Display;
use std::sync::{Arc, Mutex, PoisonError};

use serde::Serialize;
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use uuid::Uuid;

use super::detect::MeetingApp;
use super::recorder::{Channel, Tap};
use crate::ports::PortError;

/// The recorder's rate (decision: 16 kHz mono).
const SAMPLE_RATE: usize = 16_000;
/// 100 ms per frame sent, per channel.
const FRAME: usize = SAMPLE_RATE / 10;
/// A channel a second behind (it failed or went quiet) no longer holds the other one back.
const MAX_LAG: usize = SAMPLE_RATE;
const SHOWN_LINES: usize = 3;
/// A final result of the same voice that starts within this of the last one's end goes on the same line (a turn);
/// a longer pause, or another voice, starts a new one.
pub const TURN_PAUSE_MS: u64 = 3_500;

/// Why Deepgram doesn't caption a recording or transcribe a meeting, as the view says it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trouble {
    /// No Deepgram key (Meetings settings › Transcription).
    NoKey,
    /// Deepgram refused the key.
    Refused,
    /// The Deepgram account has no credit left.
    NoCredit,
    /// Too many requests at once.
    RateLimited,
    /// Deepgram couldn't be reached (no internet, or it answered something else).
    Unreachable,
    /// The stream was working and broke.
    Stopped,
    /// Deepgram refused the request itself (MT's `RequestRefused`): not retried by itself.
    Other,
}

impl Trouble {
    const ALL: [Trouble; 7] = [
        Trouble::NoKey,
        Trouble::Refused,
        Trouble::NoCredit,
        Trouble::RateLimited,
        Trouble::Unreachable,
        Trouble::Stopped,
        Trouble::Other,
    ];

    fn code(self) -> &'static str {
        match self {
            Trouble::NoKey => "no_key",
            Trouble::Refused => "refused",
            Trouble::NoCredit => "no_credit",
            Trouble::RateLimited => "rate_limited",
            Trouble::Unreachable => "unreachable",
            Trouble::Stopped => "stopped",
            Trouble::Other => "other",
        }
    }

    /// The error a Deepgram transcription returns for this reason. The reason travels in the message, so
    /// `of` reads it back where processing fails, without a Deepgram-only error type in the port.
    pub fn error(self, detail: impl Display) -> PortError {
        let message = format!("Deepgram {}: {detail}", self.code());
        match self {
            Trouble::Other => PortError::Failed(message),
            _ => PortError::Unavailable(message),
        }
    }

    /// Why Deepgram failed, if `error` is one of `error`'s.
    pub fn of(error: &PortError) -> Option<Self> {
        let (PortError::Unavailable(message)
        | PortError::Failed(message)
        | PortError::SignInRequired(message)
        | PortError::Refused {
            detail: message, ..
        }) = error;
        let code = message.strip_prefix("Deepgram ")?.split(':').next()?;
        Self::ALL.into_iter().find(|t| t.code() == code)
    }
}

/// What the live view shows of one recording: the last final lines and the one being heard, or why there
/// are none. It stays for as long as the recording does, so a failure stays visible.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Caption {
    pub id: Uuid,
    pub app: MeetingApp,
    pub lines: Vec<String>,
    pub partial: String,
    /// Each channel's line being heard (the others, me): the silent one's empty results don't clear the other's.
    #[serde(skip)]
    partials: [String; 2],
    /// The last line's channel, voice and end, for `TURN_PAUSE_MS`.
    #[serde(skip)]
    last: Option<(usize, Option<u32>, u64)>,
    /// Deepgram has answered at least once.
    pub live: bool,
    pub trouble: Option<Trouble>,
}

impl Caption {
    pub fn new(id: Uuid, app: MeetingApp) -> Self {
        Self {
            id,
            app,
            lines: Vec::new(),
            partial: String::new(),
            partials: Default::default(),
            last: None,
            live: false,
            trouble: None,
        }
    }

    /// `channel`: 0 the others, 1 me; `voice`: which of the channel's speakers; times in ms of audio sent.
    pub fn heard(
        &mut self,
        channel: usize,
        voice: Option<u32>,
        text: &str,
        is_final: bool,
        start_ms: u64,
        end_ms: u64,
    ) {
        self.live = true;
        let Some(partial) = self.partials.get_mut(channel) else {
            return;
        };
        *partial = if is_final {
            String::new()
        } else {
            text.to_string()
        };
        self.partial = self
            .partials
            .iter()
            .filter(|p| !p.is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join(" ");
        let text = text.trim();
        if !is_final || text.is_empty() {
            return;
        }
        match (self.last, self.lines.last_mut()) {
            (Some((c, v, end)), Some(line))
                if c == channel && v == voice && start_ms <= end + TURN_PAUSE_MS =>
            {
                line.push(' ');
                line.push_str(text);
            }
            _ => {
                self.lines.push(text.to_string());
                let extra = self.lines.len().saturating_sub(SHOWN_LINES);
                self.lines.drain(..extra);
            }
        }
        self.last = Some((channel, voice, end_ms));
    }
}

/// The recorder's tap and the interleaved stream it feeds (the others, then me); the stream ends when the tap is
/// dropped.
pub fn tap() -> (Tap, UnboundedReceiver<Vec<i16>>) {
    let (frames, mixed) = unbounded_channel();
    let mixer = Mutex::new(Mixer::default());
    let tap: Tap = Arc::new(move |channel, samples| {
        let frames_now = mixer
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(channel, samples);
        for frame in frames_now {
            let _ = frames.send(frame); // the stream ended: the recording goes on
        }
    });
    (tap, mixed)
}

#[derive(Default)]
struct Mixer {
    app: VecDeque<i16>,
    mic: VecDeque<i16>,
}

impl Mixer {
    fn push(&mut self, channel: Channel, samples: &[i16]) -> Vec<Vec<i16>> {
        match channel {
            Channel::App => self.app.extend(samples),
            Channel::Mic => self.mic.extend(samples),
        }
        let mut frames = Vec::new();
        while (self.app.len() >= FRAME && self.mic.len() >= FRAME)
            || self.app.len().max(self.mic.len()) >= MAX_LAG
        {
            let frame = (0..FRAME)
                .flat_map(|_| {
                    let app = self.app.pop_front().unwrap_or(0);
                    [app, self.mic.pop_front().unwrap_or(0)]
                })
                .collect();
            frames.push(frame);
        }
        frames
    }
}
