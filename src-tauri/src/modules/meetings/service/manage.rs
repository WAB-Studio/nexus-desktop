//! What the Meetings view does to a meeting: retry one whose processing failed or waits, and delete a past
//! meeting or one stuck or waiting in processing, with its rows and its folder.

use std::fs;
use std::io::{self, ErrorKind};
use std::path::Path;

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
        if self.busy().contains(&id) {
            return Err(MeetingError::WrongAnswer(id));
        }
        self.release(id);
        self.store.delete(id)?;
        Ok(remove_folder(&self.root, id)?)
    }

    /// The meetings no delete may take (RF-42): recording, being processed, or waiting for Keep or Discard.
    pub fn busy(&self) -> Vec<Uuid> {
        let sessions = self.sessions.iter().filter(|s| match s.state {
            MeetingState::Ready { .. } => false,
            MeetingState::Processing { .. } => {
                self.taken.contains(&s.id)
                    && !self.is_failed(s.id)
                    && !self.is_awaiting(s.id)
                    && self.waits(s.id).is_none()
            }
            _ => true,
        });
        let unfinished = self.unfinished.iter().map(|(_, m)| m.id);
        unfinished.chain(sessions.map(|s| s.id)).collect()
    }

    /// Lets go of meetings whose rows a range delete already took, and deletes their folders (RF-42).
    pub fn forget_deleted(&mut self, ids: &[Uuid]) {
        for &id in ids {
            self.release(id);
            if let Err(e) = remove_folder(&self.root, id) {
                log::warn!("meeting {id} folder not deleted: {:?}", e.kind());
            }
        }
    }

    fn release(&mut self, id: Uuid) {
        self.sessions.retain(|s| s.id != id);
        self.taken.retain(|t| *t != id);
        self.failed.retain(|t| *t != id);
        self.waiting.retain(|(t, _)| *t != id);
        self.troubles.retain(|(t, _)| *t != id);
        self.forget_approval(id);
        self.servers.retain(|(s, _)| *s != id);
    }
}

fn remove_folder(root: &Path, id: Uuid) -> io::Result<()> {
    match fs::remove_dir_all(root.join(id.to_string())) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}
