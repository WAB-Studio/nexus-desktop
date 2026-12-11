//! Meetings use cases: follow detected calls, ask before recording, record several at once
//! (RF-29: each app's audio on its own, the mic in every session), recover cut recordings, ask
//! for the Discord server (RF-31) and hand out what is ready to process.

use std::fs;
use std::mem;
use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::detect::{DetectedMeeting, MeetingApp};
use super::discord::guess_server;
use super::live::Trouble;
use super::manifest::{self, Manifest};
use super::meter::OnLevel;
use super::processing::Job;
use super::recorder::Tap;
use super::state::{MeetingState, Session, WrongState};
use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, Device};
use crate::ports::meeting_store::MeetingStore;

mod approval;
pub mod change;
pub mod manage;
pub mod start;

/// Detection ticks a call may go unseen before it counts as ended (a reconnect, a brief mic
/// release). With the 3 s tick, 15 s.
const GRACE_TICKS: u32 = 5;
/// Shorter than this it was a Start then Stop, not a meeting: nothing is kept.
const MIN_LENGTH_MS: u64 = 5_000;
/// RF-27: ticks an unanswered "Record this meeting?" stays before it goes as "Not now". With the 3 s tick, 30 s;
/// counted here, so a prompt window closed or reloaded can't leave it asking.
const ASK_TICKS: u32 = 10;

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
    /// RF-31: the call ended; confirm or correct the guessed server.
    Server {
        id: Uuid,
        app: MeetingApp,
        guess: String,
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
    #[error("meeting {0} isn't recording")]
    NotRecording(Uuid),
    #[error("disk: {0}")]
    Disk(String),
    /// MT's rule: a meeting keeps its audio or its transcript; this half can't go now.
    #[error("meeting {0} must keep this half")]
    NotRemovable(Uuid),
    /// Deleted meanwhile (another window, the test MCP's reset): nothing was done.
    #[error("meeting {0} no longer exists")]
    Gone(Uuid),
    /// A channel couldn't hear what it was asked to mid-recording; it goes on with what it had.
    #[error("source: {0}")]
    Source(String),
    /// A rename to nothing: the title it had stays (R4-13).
    #[error("meeting {0} can't be renamed to a blank title")]
    BlankTitle(Uuid),
    /// "You" names the microphone: another voice can't take it (R4-12).
    #[error("meeting {0}: \"you\" is the microphone's name")]
    ReservedName(Uuid),
}

impl From<WrongState> for MeetingError {
    fn from(e: WrongState) -> Self {
        Self::WrongAnswer(e.0)
    }
}

impl From<PortError> for MeetingError {
    fn from(e: PortError) -> Self {
        Self::Disk(e.to_string())
    }
}

impl From<std::io::Error> for MeetingError {
    fn from(e: std::io::Error) -> Self {
        Self::Disk(e.to_string())
    }
}

/// Starts the live captions of a recording, if they can run (RF-30).
pub type LiveCaptions = Box<dyn Fn(Uuid, MeetingApp) -> Option<Tap> + Send>;

/// A declined call: not asked again until it ends.
struct Declined {
    app: MeetingApp,
    process_id: u32,
    missing: u32,
}

pub struct Meetings {
    pub(super) root: PathBuf,
    capture: Arc<dyn AudioCapture>,
    pub(super) store: Arc<dyn MeetingStore>,
    pub(super) sessions: Vec<Session>,
    declined: Vec<Declined>,
    pub(super) unfinished: Vec<(PathBuf, Manifest)>,
    /// Discord meetings whose server hasn't been confirmed, with the guess.
    pub(super) servers: Vec<(Uuid, String)>,
    /// Handed out to process: not handed out again.
    pub(super) taken: Vec<Uuid>,
    /// Handed out, and processing stopped on an error that waits for a retry from the view.
    failed: Vec<Uuid>,
    /// Handed out, and waiting to try again by itself, with why.
    waiting: Vec<(Uuid, manage::Wait)>,
    /// A try is running on them now: only these are shown as transcribing or summarizing.
    trying: Vec<Uuid>,
    /// Why Deepgram failed on the last try of a waiting or failed meeting.
    troubles: Vec<(Uuid, Trouble)>,
    /// Windows' default output and microphone at the last detection tick.
    defaults: [Option<Device>; 2],
    live: Option<LiveCaptions>,
    /// Deepgram's language for every recording (Settings › Meetings › Deepgram); `None` mixes.
    pub language: Option<String>,
    /// RF-30: groups handed out but waiting for the person to approve paying Deepgram.
    awaiting: Vec<Vec<Uuid>>,
    approved: Vec<Uuid>,
    /// Gets the levels of every recording's channels.
    levels: Option<OnLevel>,
    /// While the test MCP is on: what recordings and meters hear instead of the PC (RNF-07).
    test_capture: Option<Arc<dyn AudioCapture>>,
    /// Test mode: the meters hear the PC's devices all the same (`set_real_meters`).
    real_meters: bool,
}

impl Meetings {
    /// `root` holds one folder per recording; the ones cut short are offered for recovery and
    /// the ones ended but not processed (Nexus closed meanwhile) go back to processing.
    pub fn new(
        root: PathBuf,
        capture: Arc<dyn AudioCapture>,
        store: Arc<dyn MeetingStore>,
    ) -> Self {
        let mut meetings = Self {
            unfinished: manifest::unfinished(&root),
            root,
            capture,
            store,
            sessions: Vec::new(),
            declined: Vec::new(),
            servers: Vec::new(),
            taken: Vec::new(),
            failed: Vec::new(),
            waiting: Vec::new(),
            trying: Vec::new(),
            troubles: Vec::new(),
            defaults: [None, None],
            live: None,
            language: None,
            awaiting: Vec::new(),
            approved: Vec::new(),
            levels: None,
            test_capture: None,
            real_meters: false,
        };
        for (dir, m) in manifest::all(&meetings.root) {
            let pending = meetings.store.pending(m.id).unwrap_or_else(|e| {
                log::warn!("meeting {}: not known whether it is processed: {e}", m.id);
                false
            });
            if m.ended_at_ms.is_some() && pending {
                meetings.processing(Session::recovered(m.id, m.app, m.title.clone(), dir), &m);
            }
        }
        meetings
    }

    pub fn set_live_captions(&mut self, live: LiveCaptions) {
        self.live = Some(live);
    }

    pub fn set_levels(&mut self, levels: OnLevel) {
        self.levels = Some(levels);
    }

    /// A session now in `Processing`; Discord asks for its server first (RF-31).
    fn processing(&mut self, session: Session, manifest: &Manifest) {
        if session.app == MeetingApp::Discord && manifest.server.is_none() {
            let guess = guess_server(&manifest.title).unwrap_or_default();
            self.servers.push((session.id, guess));
        }
        self.sessions.push(session);
    }

    /// One detection tick with the calls seen now.
    pub fn observe(&mut self, seen: &[DetectedMeeting]) {
        let is_seen = |app, pid| seen.iter().any(|m| m.app == app && m.process_id == pid);
        let mut ended = Vec::new();
        for mut session in mem::take(&mut self.sessions) {
            if matches!(session.state, MeetingState::Asking) {
                session.asked += 1;
                if session.asked >= ASK_TICKS {
                    self.decline(&session);
                    continue;
                }
            }
            if session.is_live() && !session.manual {
                let seen_now = is_seen(session.app, session.process_id);
                session.missing = if seen_now { 0 } else { session.missing + 1 };
            }
            if !session.is_live() || session.missing < GRACE_TICKS {
                self.sessions.push(session);
                continue;
            }
            // The call ended: a recording moves on to processing, an unanswered question goes.
            if let Ok(dir) = session.stop() {
                ended.push((session, dir));
            }
        }
        for (session, dir) in ended {
            let _ = self.ended(session, dir);
        }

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
            let known = self.sessions.iter().any(|s| {
                s.is_live()
                    && (followed(s.app, s.process_id)
                        || (s.manual && s.process_id == meeting.process_id))
            }) || self.declined.iter().any(|d| followed(d.app, d.process_id));
            if !known {
                let mut session = Session::detected(meeting);
                if session.ask().is_ok() {
                    self.sessions.push(session);
                }
            }
        }
    }

    /// Calls declined so far are asked about again: a new test scenario's calls are new calls, though the
    /// scenario reports them on Nexus's own process.
    pub fn ask_again(&mut self) {
        self.declined.clear();
    }

    /// Quitting: every recording stops and its manifest gets its end, so the next start processes
    /// it instead of asking to recover it.
    pub fn end_recordings(&mut self) {
        for session in &mut self.sessions {
            let Ok(dir) = session.stop() else {
                continue; // not recording
            };
            if let Err(e) = manifest::end(&dir, manifest::now_ms()) {
                log::warn!(
                    "meeting {}: its end not written: {:?}",
                    session.id,
                    e.kind()
                );
            }
        }
    }

    /// A recording stopped: on to processing, or (`false`) discarded as too short. If the manifest can't be
    /// ended, the recording is offered for recovery on the next start.
    fn ended(&mut self, session: Session, dir: PathBuf) -> bool {
        match manifest::end(&dir, manifest::now_ms()).and_then(|()| manifest::read(&dir)) {
            Ok(manifest) if manifest::length(&manifest) < MIN_LENGTH_MS => {
                if let Err(e) = self.store.delete(manifest.id) {
                    log::warn!(
                        "meeting {}: too short, its row not deleted: {e}",
                        manifest.id
                    );
                }
                if let Err(e) = fs::remove_dir_all(&dir) {
                    log::warn!(
                        "meeting {}: too short, its folder not deleted: {:?}",
                        manifest.id,
                        e.kind()
                    );
                }
                false
            }
            Ok(manifest) => {
                if let Err(e) = self.store.end(manifest.id, manifest::length(&manifest)) {
                    log::warn!("meeting {}: its end not stored: {e}", manifest.id);
                }
                self.processing(session, &manifest);
                true
            }
            Err(_) => {
                self.sessions.push(session);
                true
            }
        }
    }

    /// The user's Stop: the recording goes on to processing (`true`) or, under 5 s, is discarded, and the call,
    /// still going on, isn't asked about again until it ends.
    pub fn stop(&mut self, id: Uuid) -> Result<bool, MeetingError> {
        let index = self
            .sessions
            .iter()
            .position(|s| s.id == id && matches!(s.state, MeetingState::Recording(_)))
            .ok_or(MeetingError::NotRecording(id))?;
        let mut session = self.sessions.remove(index);
        let dir = session.stop()?;
        self.decline(&session);
        Ok(self.ended(session, dir))
    }

    /// Every recording running now.
    pub fn recording(&self) -> Vec<Uuid> {
        self.sessions
            .iter()
            .filter(|s| matches!(s.state, MeetingState::Recording(_)))
            .map(|s| s.id)
            .collect()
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
        let servers = self.servers.iter().filter_map(|(id, guess)| {
            let session = self.sessions.iter().find(|s| s.id == *id)?;
            Some(Prompt::Server {
                id: *id,
                app: session.app,
                guess: guess.clone(),
            })
        });
        asking.chain(unfinished).chain(servers).collect()
    }

    /// RF-31: the server as the user confirmed or corrected it; empty clears it.
    pub fn answer_server(&mut self, id: Uuid, server: &str) -> Result<(), MeetingError> {
        let index = self
            .servers
            .iter()
            .position(|(s, _)| *s == id)
            .ok_or(MeetingError::UnknownPrompt(id))?;
        let dir = self.root.join(id.to_string());
        let mut manifest = manifest::read(&dir)?;
        manifest.server = Some(server.trim().to_string());
        manifest::write(&dir, &manifest)?;
        self.servers.remove(index);
        Ok(())
    }

    /// Groups of meetings ready to process together: ended, overlapping in time (RF-29), none of
    /// them still recording or waiting for its server. Each is handed out once.
    pub fn take_jobs(&mut self) -> Vec<Vec<Job>> {
        // Recordings still running count with an open end: who overlaps them must wait.
        let open: Vec<(bool, Job)> = self
            .sessions
            .iter()
            .filter_map(|s| match &s.state {
                MeetingState::Recording(r) => Some((false, r.dir().to_path_buf())),
                MeetingState::Processing { dir } if !self.taken.contains(&s.id) => {
                    Some((!self.servers.iter().any(|(id, _)| *id == s.id), dir.clone()))
                }
                _ => None,
            })
            .filter_map(|(ready, dir)| {
                Some((
                    ready,
                    Job {
                        manifest: manifest::read(&dir).ok()?,
                        dir,
                    },
                ))
            })
            .collect();
        let overlap = |a: &Manifest, b: &Manifest| {
            let end = |m: &Manifest| m.ended_at_ms.unwrap_or(u64::MAX);
            a.started_at_ms < end(b) && b.started_at_ms < end(a)
        };
        let mut groups: Vec<Vec<usize>> = Vec::new();
        for i in 0..open.len() {
            let (touching, mut rest): (Vec<_>, Vec<_>) = groups.into_iter().partition(|g| {
                g.iter()
                    .any(|&j| overlap(&open[i].1.manifest, &open[j].1.manifest))
            });
            let mut group: Vec<usize> = touching.into_iter().flatten().collect();
            group.push(i);
            rest.push(group);
            groups = rest;
        }
        let mut jobs = Vec::new();
        for group in groups.into_iter().filter(|g| g.iter().all(|&i| open[i].0)) {
            let group: Vec<Job> = group.into_iter().map(|i| open[i].1.clone()).collect();
            self.taken.extend(group.iter().map(|job| job.manifest.id));
            jobs.push(group);
        }
        jobs
    }

    /// Transcribed, summarized and its note sent: `Ready`.
    pub fn processed(&mut self, id: Uuid) -> Result<(), MeetingError> {
        self.taken.retain(|t| *t != id);
        let session = self
            .sessions
            .iter_mut()
            .find(|s| s.id == id)
            .ok_or(MeetingError::UnknownPrompt(id))?;
        Ok(session.processed()?)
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
            Answer::Record => self.record_detected(index),
            Answer::NotNow => {
                let session = self.sessions.remove(index);
                self.decline(&session);
                Ok(())
            }
            Answer::Keep | Answer::Discard => Err(WrongState(id).into()),
        }
    }

    /// "Not now": the call isn't asked about again until it ends.
    fn decline(&mut self, session: &Session) {
        self.declined.push(Declined {
            app: session.app,
            process_id: session.process_id,
            missing: 0,
        });
    }

    fn recover(&mut self, index: usize, answer: Answer) -> Result<(), MeetingError> {
        let (dir, manifest) = &self.unfinished[index];
        match answer {
            Answer::Keep => {
                manifest::keep(dir)?;
                // Its length was never stored: it ended when its last chunk was written.
                let kept = manifest::read(dir)?;
                if let Err(e) = self.store.end(kept.id, manifest::length(&kept)) {
                    log::warn!("meeting {}: its end not stored: {e}", kept.id);
                }
                let session = Session::recovered(
                    manifest.id,
                    manifest.app,
                    manifest.title.clone(),
                    dir.clone(),
                );
                let manifest = manifest.clone();
                self.processing(session, &manifest);
            }
            Answer::Discard => {
                self.store.delete(manifest.id)?;
                fs::remove_dir_all(dir)?;
            }
            Answer::Record | Answer::NotNow => return Err(WrongState(manifest.id).into()),
        }
        self.unfinished.remove(index);
        Ok(())
    }
}
