//! Changing what a recording hears mid-meeting, as Meeting Transcriber's card does while it records: "the
//! others" to another program or all audio, "me" to another microphone or none. The channel's thread opens
//! the new source and only then lets the old one go, so nothing is lost if it can't; each change is kept as
//! a `capture_source_changes` row. Also noticing that the followed program is gone.

use std::sync::mpsc::Receiver;

use uuid::Uuid;

use super::{MeetingError, Meetings};
use crate::modules::meetings::manifest;
use crate::modules::meetings::recorder::{Channel, Recording};
use crate::modules::meetings::sources::{Mic, Others, SourceChange};
use crate::modules::meetings::state::MeetingState;
use crate::ports::PortError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Others(Others),
    /// `None`: no microphone from now on.
    Mic(Option<Mic>),
}

impl Meetings {
    /// Asks the recording's channel to hear something else. The answer comes from the channel's thread: wait
    /// for it without holding the meetings, then call `switched`.
    pub fn switch(
        &self,
        id: Uuid,
        change: &Change,
    ) -> Result<Receiver<Result<(), PortError>>, MeetingError> {
        let recording = self.recording_of(id)?;
        Ok(match change {
            Change::Others(others) => recording.switch(Channel::App, Some(others.source())),
            Change::Mic(mic) => recording.switch(Channel::Mic, mic.as_ref().map(Mic::source)),
        })
    }

    /// The channel hears the new source now: kept on the recording and in the store.
    pub fn switched(&mut self, id: Uuid, change: Change) -> Result<(), MeetingError> {
        let recording = self
            .sessions
            .iter_mut()
            .filter(|s| s.id == id)
            .find_map(|s| match &mut s.state {
                MeetingState::Recording(r) => Some(r),
                _ => None,
            })
            .ok_or(MeetingError::NotRecording(id))?;
        let at = manifest::now_ms();
        let row = match change {
            Change::Others(others) => {
                let row = SourceChange::others(at, &recording.others, &others);
                recording.others = others;
                recording.program_gone = false;
                row
            }
            Change::Mic(mic) => {
                let row = SourceChange::mic(at, recording.mic.as_ref(), mic.as_ref());
                recording.mic = mic;
                row
            }
        };
        if let Err(e) = self.store.source_changed(id, &row) {
            log::warn!("meeting {id}: its source change not stored: {e}");
        }
        Ok(())
    }

    /// One detection tick's running processes: a recording whose program is not among them has lost it.
    pub fn programs_running(&mut self, running: &[u32]) {
        for session in &mut self.sessions {
            if let MeetingState::Recording(r) = &mut session.state
                && let Others::Program(program) = &r.others
            {
                r.program_gone = !running.contains(&program.process_id);
            }
        }
    }

    fn recording_of(&self, id: Uuid) -> Result<&Recording, MeetingError> {
        self.sessions
            .iter()
            .filter(|s| s.id == id)
            .find_map(|s| match &s.state {
                MeetingState::Recording(r) => Some(r),
                _ => None,
            })
            .ok_or(MeetingError::NotRecording(id))
    }
}
