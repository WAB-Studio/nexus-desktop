//! Changing what a recording hears mid-meeting, as Meeting Transcriber's card does while it records: "the
//! others" to another program or all audio, "me" to another microphone or none. The channel's thread opens
//! the new source and only then lets the old one go, so nothing is lost if it can't; each change is kept as
//! a `capture_source_changes` row. Also noticing that the followed program is gone, and that Windows moved the
//! default output or microphone.

use std::mem;
use std::sync::mpsc::Receiver;

use uuid::Uuid;

use super::{MeetingError, Meetings};
use crate::modules::meetings::manifest;
use crate::modules::meetings::recorder::{Channel, Recording};
use crate::modules::meetings::sources::{Mic, Moved, Others, SourceChange};
use crate::modules::meetings::state::MeetingState;
use crate::ports::PortError;
use crate::ports::audio::Device;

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

    /// One detection tick's default devices (`AudioCapture::default_device`). A recording of all audio is told
    /// Windows moved it (the loopback follows the default output by itself); a recording on the default
    /// microphone, opened once, comes back with the move, to be switched to the new one (`Change::Mic`) and
    /// then told (`moved`). The first tick only learns them.
    pub fn defaults_now(
        &mut self,
        output: Option<Device>,
        mic: Option<Device>,
    ) -> Vec<(Uuid, Moved)> {
        let at_ms = manifest::now_ms();
        let [was_output, was_mic] = mem::replace(&mut self.defaults, [output.clone(), mic.clone()]);
        let change = |channel: u8, was: Option<Device>, now: Option<Device>| match (was, now) {
            (Some(was), Some(now)) if was.id != now.id => Some(Moved {
                channel,
                from: was.name,
                to: now.name,
                at_ms,
            }),
            _ => None,
        };
        let output = change(0, was_output, output);
        let mic = change(1, was_mic, mic);
        let mut switch = Vec::new();
        for session in &mut self.sessions {
            let MeetingState::Recording(r) = &mut session.state else {
                continue;
            };
            if let (Others::All, Some(moved)) = (&r.others, &output) {
                let row = SourceChange {
                    at_ms,
                    channel: 0,
                    heard: moved.to.clone(),
                    was_hearing: moved.from.clone(),
                    device_id: None,
                    mode: Some(r.others.mode()),
                };
                if let Err(e) = self.store.source_changed(session.id, &row) {
                    log::warn!("meeting {}: its device change not stored: {e}", session.id);
                }
                r.moved = Some(moved.clone());
            }
            if let (Some(Mic { id: None, .. }), Some(moved)) = (&r.mic, &mic) {
                switch.push((session.id, moved.clone()));
            }
        }
        switch
    }

    /// The recording now hears the device Windows moved it to: the view says so.
    pub fn moved(&mut self, id: Uuid, moved: Moved) {
        for session in &mut self.sessions {
            if let MeetingState::Recording(r) = &mut session.state
                && session.id == id
            {
                r.moved = Some(moved.clone());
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
