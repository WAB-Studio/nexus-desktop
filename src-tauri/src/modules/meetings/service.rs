//! Meetings use cases: follow detected calls, ask before recording, record several at once
//! (RF-29: each app's audio on its own, the mic in every session) and recover cut recordings.

use std::fs;
use std::mem;
use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::detect::{DetectedMeeting, MeetingApp};
use super::manifest::{self, Manifest};
use super::recorder::Recording;
use super::state::{MeetingState, Session, WrongState};
use crate::ports::audio::AudioCapture;

/// Detection ticks a call may go unseen before it counts as ended (a reconnect, a brief mic
/// release). With the 3 s tick, 15 s.
const GRACE_TICKS: u32 = 5;

/// What the prompt window asks. Never anything recorded without the user's answer.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Prompt {
    Record {
        id: Uuid,
        app: MeetingApp,
        title: String,
    },
    Recover {
        id: Uuid,
        app: MeetingApp,
        title: String,
        started_at_ms: u64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Answer {
    Record,
    NotNow,
    Keep,
    Discard,
}

/// Errors reach the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum MeetingError {
    #[error("no such prompt: {0}")]
    UnknownPrompt(Uuid),
    #[error("that answer doesn't fit meeting {0}")]
    WrongAnswer(Uuid),
    #[error("disk: {0}")]
    Disk(String),
}

impl From<WrongState> for MeetingError {
    fn from(e: WrongState) -> Self {
        Self::WrongAnswer(e.0)
    }
}

impl From<std::io::Error> for MeetingError {
    fn from(e: std::io::Error) -> Self {
        Self::Disk(e.to_string())
    }
}

/// A declined call: not asked again until it ends.
struct Declined {
    app: MeetingApp,
    process_id: u32,
    missing: u32,
}

pub struct Meetings {
    root: PathBuf,
    capture: Arc<dyn AudioCapture>,
    sessions: Vec<Session>,
    declined: Vec<Declined>,
    unfinished: Vec<(PathBuf, Manifest)>,
}

impl Meetings {
    /// `root` holds one folder per recording; the ones cut short are offered for recovery.
    pub fn new(root: PathBuf, capture: Arc<dyn AudioCapture>) -> Self {
        let unfinished = manifest::unfinished(&root);
        Self {
            root,
            capture,
            sessions: Vec::new(),
            declined: Vec::new(),
            unfinished,
        }
    }

    /// One detection tick with the calls seen now.
    pub fn observe(&mut self, seen: &[DetectedMeeting]) {
        let is_seen = |app, pid| seen.iter().any(|m| m.app == app && m.process_id == pid);
        let mut sessions = Vec::with_capacity(self.sessions.len());
        for mut session in mem::take(&mut self.sessions) {
            if session.is_live() {
                let seen_now = is_seen(session.app, session.process_id);
                session.missing = if seen_now { 0 } else { session.missing + 1 };
            }
            if !session.is_live() || session.missing < GRACE_TICKS {
                sessions.push(session);
                continue;
            }
            // The call ended: a recording moves on to processing, an unanswered question goes.
            if let Ok(dir) = session.stop() {
                // If this fails the recording is offered for recovery on the next start.
                let _ = manifest::end(&dir, manifest::now_ms());
                sessions.push(session);
            }
        }
        self.sessions = sessions;

        for declined in &mut self.declined {
            declined.missing = if is_seen(declined.app, declined.process_id) {
                0
            } else {
                declined.missing + 1
            };
        }
        self.declined.retain(|d| d.missing < GRACE_TICKS);

        for meeting in seen.iter().filter(|m| m.recognized) {
            let followed = |app, pid| app == meeting.app && pid == meeting.process_id;
            let known = self
                .sessions
                .iter()
                .any(|s| s.is_live() && followed(s.app, s.process_id))
                || self.declined.iter().any(|d| followed(d.app, d.process_id));
            if !known {
                let mut session = Session::detected(meeting);
                session.ask().expect("a new session is detected");
                self.sessions.push(session);
            }
        }
    }

    pub fn sessions(&self) -> &[Session] {
        &self.sessions
    }

    pub fn prompts(&self) -> Vec<Prompt> {
        let asking = self
            .sessions
            .iter()
            .filter(|s| matches!(s.state, MeetingState::Asking))
            .map(|s| Prompt::Record {
                id: s.id,
                app: s.app,
                title: s.title.clone(),
            });
        let unfinished = self.unfinished.iter().map(|(_, m)| Prompt::Recover {
            id: m.id,
            app: m.app,
            title: m.title.clone(),
            started_at_ms: m.started_at_ms,
        });
        asking.chain(unfinished).collect()
    }

    pub fn answer(&mut self, id: Uuid, answer: Answer) -> Result<(), MeetingError> {
        if let Some(index) = self.unfinished.iter().position(|(_, m)| m.id == id) {
            return self.recover(index, answer);
        }
        let index = self
            .sessions
            .iter()
            .position(|s| s.id == id && matches!(s.state, MeetingState::Asking))
            .ok_or(MeetingError::UnknownPrompt(id))?;
        match answer {
            Answer::Record => self.record(index),
            Answer::NotNow => {
                let session = self.sessions.remove(index);
                self.declined.push(Declined {
                    app: session.app,
                    process_id: session.process_id,
                    missing: 0,
                });
                Ok(())
            }
            Answer::Keep | Answer::Discard => Err(WrongState(id).into()),
        }
    }

    fn record(&mut self, index: usize) -> Result<(), MeetingError> {
        let session = &mut self.sessions[index];
        let dir = self.root.join(session.id.to_string());
        fs::create_dir_all(&dir)?;
        manifest::write(
            &dir,
            &Manifest {
                id: session.id,
                app: session.app,
                title: session.title.clone(),
                process_id: session.process_id,
                started_at_ms: manifest::now_ms(),
                ended_at_ms: None,
            },
        )?;
        let recording = Recording::start(dir, &self.capture, session.process_id);
        Ok(session.record(recording)?)
    }

    fn recover(&mut self, index: usize, answer: Answer) -> Result<(), MeetingError> {
        let (dir, manifest) = &self.unfinished[index];
        match answer {
            Answer::Keep => {
                manifest::keep(dir)?;
                let session = Session::recovered(
                    manifest.id,
                    manifest.app,
                    manifest.title.clone(),
                    dir.clone(),
                );
                self.sessions.push(session);
            }
            Answer::Discard => fs::remove_dir_all(dir)?,
            Answer::Record | Answer::NotNow => return Err(WrongState(manifest.id).into()),
        }
        self.unfinished.remove(index);
        Ok(())
    }
}
