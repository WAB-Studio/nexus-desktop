//! What the Meetings view does to a meeting: retry one whose processing failed or waits, and delete a past
//! meeting or one stuck or waiting in processing, with its rows and its folder.

use std::fs;
use std::io::ErrorKind;

use uuid::Uuid;

use super::{MeetingError, Meetings};
use crate::modules::meetings::live::Trouble;
use crate::modules::meetings::state::MeetingState;

/// Why a handed-out meeting isn't being processed now; it tries again by itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wait {
    /// The test MCP is on and this isn't one of its recordings: it goes on when the test ends.
    Paused,
    /// Deepgram, Claude or Nodex didn't answer.
    Unreachable,
}

impl Meetings {
    /// `ids` wait for `why`, or (`None`) are being processed now.
    pub fn wait(&mut self, ids: &[Uuid], why: Option<Wait>) {
        self.waiting.retain(|(id, _)| !ids.contains(id));
        if let Some(why) = why {
            self.waiting.extend(ids.iter().map(|&id| (id, why)));
        }
    }

    /// Why Deepgram failed on `ids`' last try; `None` when it didn't (or the try succeeded).
    pub fn troubled(&mut self, ids: &[Uuid], why: Option<Trouble>) {
        self.troubles.retain(|(id, _)| !ids.contains(id));
        if let Some(why) = why {
            self.troubles.extend(ids.iter().map(|&id| (id, why)));
        }
    }

    pub fn trouble(&self, id: Uuid) -> Option<Trouble> {
        self.troubles
            .iter()
            .find(|(t, _)| *t == id)
            .map(|(_, why)| *why)
    }

    pub fn waits(&self, id: Uuid) -> Option<Wait> {
        self.waiting
            .iter()
            .find(|(w, _)| *w == id)
            .map(|(_, why)| *why)
    }

    /// Still followed: not deleted meanwhile.
    pub fn has(&self, id: Uuid) -> bool {
        self.sessions.iter().any(|s| s.id == id)
    }

    /// Processing stopped on an error that isn't retried by itself.
    pub fn failed(&mut self, ids: &[Uuid]) {
        self.failed.extend(ids);
    }

    pub fn is_failed(&self, id: Uuid) -> bool {
        self.failed.contains(&id)
    }

    /// Every failed meeting goes back together, so the next tick groups the overlapping ones again (RF-29). A
    /// waiting one is only woken (the caller wakes the background job).
    pub fn retry(&mut self, id: Uuid) -> Result<(), MeetingError> {
        if self.waits(id).is_some() {
            return Ok(());
        }
        if !self.is_failed(id) {
            return Err(MeetingError::WrongAnswer(id));
        }
        self.taken.retain(|t| !self.failed.contains(t));
        self.failed.clear();
        Ok(())
    }

    /// Refused while it records, is being processed, or waits for Keep or Discard (answered instead).
    pub fn delete(&mut self, id: Uuid) -> Result<(), MeetingError> {
        if !self.has(id) && !self.store.exists(id)? {
            return Err(MeetingError::Gone(id));
        }
        if self.unfinished.iter().any(|(_, m)| m.id == id) {
            return Err(MeetingError::WrongAnswer(id));
        }
        if let Some(index) = self.sessions.iter().position(|s| s.id == id) {
            let busy = match self.sessions[index].state {
                MeetingState::Ready { .. } => false,
                MeetingState::Processing { .. } => {
                    self.taken.contains(&id)
                        && !self.is_failed(id)
                        && !self.is_awaiting(id)
                        && self.waits(id).is_none()
                }
                _ => true,
            };
            if busy {
                return Err(MeetingError::WrongAnswer(id));
            }
            self.sessions.remove(index);
        }
        self.taken.retain(|t| *t != id);
        self.failed.retain(|t| *t != id);
        self.waiting.retain(|(t, _)| *t != id);
        self.troubles.retain(|(t, _)| *t != id);
        self.forget_approval(id);
        self.servers.retain(|(s, _)| *s != id);
        self.store.delete(id)?;
        match fs::remove_dir_all(self.root.join(id.to_string())) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }
}
