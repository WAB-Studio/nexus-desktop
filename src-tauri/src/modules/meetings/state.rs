//! SPEC state machine: detected → asking → recording → processing → ready. Each state carries
//! only what exists in it (a running recording, a folder on disk), so no impossible state can
//! be built; a transition from the wrong state is refused and leaves the state as it was.

use std::mem;
use std::path::PathBuf;

use uuid::Uuid;

use super::detect::{DetectedMeeting, MeetingApp};
use super::note;
use super::recorder::Recording;

// One per meeting being followed, a handful at most: boxing the recording would save nothing.
#[allow(clippy::large_enum_variant)]
pub enum MeetingState {
    Detected,
    Asking,
    Recording(Recording),
    /// Recorded, waiting for transcription and the Nodex note (T15).
    Processing {
        dir: PathBuf,
    },
    Ready {
        dir: PathBuf,
    },
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("meeting {0} can't do that in its current state")]
pub struct WrongState(pub Uuid);

pub struct Session {
    pub id: Uuid,
    pub app: MeetingApp,
    pub process_id: u32,
    pub title: String,
    pub state: MeetingState,
    /// Detection ticks in a row the call was not seen.
    pub(super) missing: u32,
    /// Detection ticks it has been asking (RF-27's 30 s).
    pub(super) asked: u32,
    /// Started from the Meetings view: only the user's Stop ends it, not detection.
    pub manual: bool,
}

impl Session {
    pub fn detected(meeting: &DetectedMeeting) -> Self {
        Self {
            id: note::new_id(),
            app: meeting.app,
            process_id: meeting.process_id,
            title: meeting.title.clone(),
            state: MeetingState::Detected,
            missing: 0,
            asked: 0,
            manual: false,
        }
    }

    /// A recording cut short and kept by the user goes straight to processing.
    pub fn recovered(id: Uuid, app: MeetingApp, title: String, dir: PathBuf) -> Self {
        Self {
            id,
            app,
            process_id: 0,
            title,
            state: MeetingState::Processing { dir },
            missing: 0,
            asked: 0,
            manual: false,
        }
    }

    /// Detection still has to follow it: the call is live.
    pub fn is_live(&self) -> bool {
        matches!(
            self.state,
            MeetingState::Detected | MeetingState::Asking | MeetingState::Recording(_)
        )
    }

    pub fn ask(&mut self) -> Result<(), WrongState> {
        match self.state {
            MeetingState::Detected => {
                self.state = MeetingState::Asking;
                Ok(())
            }
            _ => Err(WrongState(self.id)),
        }
    }

    /// Only from asking: recording always follows the user's click (RF-27).
    pub fn record(&mut self, recording: Recording) -> Result<(), WrongState> {
        match self.state {
            MeetingState::Asking => {
                self.state = MeetingState::Recording(recording);
                Ok(())
            }
            _ => Err(WrongState(self.id)),
        }
    }

    /// Stops the recording and returns its folder. T15 starts transcription from here.
    pub fn stop(&mut self) -> Result<PathBuf, WrongState> {
        match mem::replace(&mut self.state, MeetingState::Detected) {
            MeetingState::Recording(recording) => {
                let dir = recording.stop();
                self.state = MeetingState::Processing { dir: dir.clone() };
                Ok(dir)
            }
            other => {
                self.state = other;
                Err(WrongState(self.id))
            }
        }
    }

    /// Transcription and note done (T15).
    pub fn processed(&mut self) -> Result<(), WrongState> {
        let MeetingState::Processing { dir } = &mut self.state else {
            return Err(WrongState(self.id));
        };
        self.state = MeetingState::Ready {
            dir: mem::take(dir),
        };
        Ok(())
    }
}
