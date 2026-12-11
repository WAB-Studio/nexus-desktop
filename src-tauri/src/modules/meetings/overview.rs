//! What the Meetings view, the prompt window and the tray show (RF-27 to RF-32): the meetings
//! followed now, with what each one does or waits for, and the processed ones with their note.

use std::path::Path;

use serde::Serialize;
use uuid::Uuid;

use super::approval;
use super::detect::MeetingApp;
use super::live::Trouble;
use super::manifest;
use super::model::Detail;
use super::recorder::{Channel, ChannelNow};
use super::service::Meetings;
use super::service::manage::Wait;
use super::sources::{Mic, Moved, Others};
use super::state::MeetingState;
use super::sync::Removed;
use super::transcript;
use crate::core::outbox::{CommandStatus, HistoryEntry};
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Current {
    pub id: Uuid,
    pub app: MeetingApp,
    pub title: String,
    pub stage: Stage,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
// A handful per refresh, serialized for the view: boxing the recording's sources would save nothing.
#[allow(clippy::large_enum_variant)]
pub enum Stage {
    Asking,
    /// Both channels, the others' audio and the mic (RF-28).
    Recording {
        started_at_ms: u64,
        /// RF-31: the Discord server guessed from its window title, part of its source's name.
        server: Option<String>,
        /// Another meeting records at the same time: both get the same mic (RF-29, by design).
        shares_mic: bool,
        paused: bool,
        /// Pauses that ended, and when the one now began: it has recorded
        /// `(paused_at_ms or now) - started_at_ms - paused_ms`.
        paused_ms: u64,
        paused_at_ms: Option<u64>,
        others: Others,
        /// `None`: no microphone.
        mic: Option<Mic>,
        others_now: ChannelNow,
        mic_now: ChannelNow,
        /// The program the others follow is no longer running.
        program_gone: bool,
        /// The last time Windows moved a channel to another default device.
        moved: Option<Moved>,
    },
    Processing {
        step: Step,
        started_at_ms: u64,
        ended_at_ms: Option<u64>,
        /// How long it recorded, pauses left out.
        duration_ms: u64,
        /// Shorter than `approval::SHORT_MS`: its approval asks whether to process it at all (R4-18).
        short: bool,
        /// Why Deepgram failed on the last try, while it waits or failed.
        trouble: Option<Trouble>,
        /// Failed because Claude's summary was refused: MT's condition (`not_the_schema`).
        refused: Option<String>,
    },
    /// Cut short (RF-28): waits for Keep or Discard.
    Interrupted {
        started_at_ms: u64,
    },
}

/// What processing does now, or what it waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Step {
    DeepgramKey,
    Transcribing,
    Summarizing,
    /// Ended and not being processed now: its turn hasn't come (a start, an overlapping recording, another try).
    Queued,
    /// RF-30: waits for the person to approve Deepgram's estimated cost.
    Approval,
    /// The test MCP is on: a real recording waits until it is turned off (RNF-07).
    Paused,
    /// Deepgram, Claude or Nodex didn't answer: it tries again by itself.
    Unreachable,
    /// Stopped on an error that isn't retried by itself: the view offers a retry.
    Failed,
}

/// A meeting in the store, with where its note is in Nodex.
#[derive(Debug, Serialize)]
pub struct Past {
    #[serde(flatten)]
    pub meeting: Detail,
    pub app: MeetingApp,
    /// `None`: no note was sent (Nodex off, or its privacy check refused it).
    pub note: Option<Note>,
    /// Its note, or the edit for its new summary, waits for Nodex to answer (R4-02): never shown as sent.
    pub note_waiting: bool,
    /// Nodex took a note for it (RF-32), wherever that note is now.
    pub note_sent: bool,
    /// RF-65: its note is in Nodex's trash or gone from Nodex.
    pub note_removed: Option<Removed>,
}

#[derive(Debug, Serialize)]
pub struct Note {
    pub title: String,
    pub folder: String,
    pub status: CommandStatus,
}

/// `has_key`: a Deepgram key is set, so transcription can run.
pub fn now(meetings: &Meetings, has_key: bool) -> Vec<Current> {
    let recording = meetings
        .sessions()
        .iter()
        .filter(|s| matches!(s.state, MeetingState::Recording(_)))
        .count();
    let mut now: Vec<Current> = meetings
        .sessions()
        .iter()
        .filter_map(|s| {
            let stage = match &s.state {
                MeetingState::Detected | MeetingState::Ready { .. } => return None,
                MeetingState::Asking => Stage::Asking,
                MeetingState::Recording(r) => {
                    let read = manifest::read(r.dir()).ok();
                    Stage::Recording {
                        started_at_ms: read.as_ref().map_or(0, |m| m.started_at_ms),
                        server: read.and_then(|m| m.server).filter(|s| !s.is_empty()),
                        shares_mic: recording > 1 && r.mic.is_some(),
                        paused: r.is_paused(),
                        paused_ms: r.pauses().0,
                        paused_at_ms: r.pauses().1,
                        others: r.others.clone(),
                        mic: r.mic.clone(),
                        others_now: r.now(Channel::App),
                        mic_now: r.now(Channel::Mic),
                        program_gone: r.program_gone,
                        moved: r.moved.clone(),
                    }
                }
                MeetingState::Processing { dir } => {
                    let read = manifest::read(dir).ok();
                    let step = step(meetings, s.id, dir, has_key);
                    Stage::Processing {
                        step,
                        started_at_ms: read.as_ref().map_or(0, |m| m.started_at_ms),
                        ended_at_ms: read.as_ref().and_then(|m| m.ended_at_ms),
                        duration_ms: read.as_ref().map_or(0, manifest::length),
                        short: read
                            .as_ref()
                            .is_some_and(|m| manifest::length(m) < approval::SHORT_MS),
                        trouble: meetings.trouble(s.id),
                        refused: (step == Step::Failed)
                            .then(|| refused(meetings.store.as_ref(), s.id))
                            .flatten(),
                    }
                }
            };
            Some(Current {
                id: s.id,
                app: s.app,
                title: s.title.clone(),
                stage,
            })
        })
        .collect();
    now.extend(meetings.unfinished.iter().map(|(_, m)| Current {
        id: m.id,
        app: m.app,
        title: m.title.clone(),
        stage: Stage::Interrupted {
            started_at_ms: m.started_at_ms,
        },
    }));
    now
}

/// The refusal of the meeting's newest summary, if it was refused.
fn refused(store: &dyn MeetingStore, id: Uuid) -> Option<String> {
    let detail = store.detail(id).ok()??;
    Some(detail.refusal?.condition)
}

/// From what is already on disk: both channels' results mean transcription is done.
fn step(meetings: &Meetings, id: Uuid, dir: &Path, has_key: bool) -> Step {
    let transcribed = [Channel::App, Channel::Mic]
        .into_iter()
        .all(|channel| transcript::cache(dir, channel).exists());
    if meetings.is_failed(id) {
        Step::Failed
    } else if meetings.is_awaiting(id) {
        Step::Approval
    } else if !transcribed && !has_key {
        Step::DeepgramKey
    } else if let Some(why) = meetings.waits(id) {
        match why {
            Wait::Paused => Step::Paused,
            Wait::Unreachable => Step::Unreachable,
        }
    } else if !meetings.is_trying(id) {
        // Never "transcribing" with no try running: a meeting recovered on start shows this until its try begins.
        Step::Queued
    } else if transcribed {
        Step::Summarizing
    } else {
        Step::Transcribing
    }
}

/// Every meeting in the store, newest first; `sent` is the outbox history, where each note's command has
/// the meeting's id.
pub fn history(store: &dyn MeetingStore, sent: &[HistoryEntry]) -> Result<Vec<Past>, PortError> {
    let mut past = Vec::new();
    let waiting = store.notes_waiting()?;
    for listed in store.list()? {
        let Some(meeting) = store.detail(listed.id)? else {
            continue; // deleted meanwhile
        };
        let note = sent
            .iter()
            .find(|e| e.command.id == listed.id)
            .map(|entry| {
                let field = |name: &str| {
                    entry.command.payload[name]
                        .as_str()
                        .unwrap_or_default()
                        .to_string()
                };
                Note {
                    title: field("title"),
                    folder: field("folder"),
                    status: entry.status,
                }
            });
        past.push(Past {
            app: manifest::app_of(&listed.context),
            note_waiting: waiting.contains(&listed.id),
            note_sent: store.sent_note(listed.id)?.is_some(),
            note_removed: store.note_removed(listed.id)?.map(|(removed, _)| removed),
            meeting,
            note,
        });
    }
    Ok(past)
}
