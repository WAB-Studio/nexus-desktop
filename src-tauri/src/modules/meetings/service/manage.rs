//! What the Meetings view does to a meeting: retry one whose processing failed or waits, and delete a past
//! meeting or one stuck or waiting in processing, with its rows and its folder.

use std::io;

use uuid::Uuid;

use super::{MeetingError, Meetings};
use crate::modules::meetings::live::Trouble;
use crate::modules::meetings::state::MeetingState;
use crate::modules::meetings::tombstone;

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

    /// A try on `ids` started (`true`) or ended.
    pub fn trying(&mut self, ids: &[Uuid], on: bool) {
        self.trying.retain(|id| !ids.contains(id));
        if on {
            self.trying.extend(ids);
        }
    }

    pub fn is_trying(&self, id: Uuid) -> bool {
        self.trying.contains(&id)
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
        log::info!(
            "meeting {id}: Retry, {} failed meetings go back",
            self.failed.len()
        );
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
        self.mark_deleted(&[id])?;
        self.release(id);
        if let Err(e) = self.store.delete(id) {
            tombstone::unmark(&self.root.join(id.to_string()));
            return Err(e.into());
        }
        self.remove_folder(id);
        log::info!("meeting {id}: deleted");
        Ok(())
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

    /// Marks the folders of meetings about to be deleted, before their rows go (RF-42); all or none.
    pub fn mark_deleted(&self, ids: &[Uuid]) -> io::Result<()> {
        let dirs: Vec<_> = ids
            .iter()
            .map(|id| self.root.join(id.to_string()))
            .collect();
        for (marked, dir) in dirs.iter().enumerate() {
            if let Err(e) = tombstone::mark(dir) {
                for done in &dirs[..marked] {
                    tombstone::unmark(done);
                }
                return Err(e);
            }
        }
        Ok(())
    }

    /// Lets go of meetings whose rows a range delete already took, and deletes their folders (RF-42).
    pub fn forget_deleted(&mut self, ids: &[Uuid]) {
        for &id in ids {
            self.release(id);
            self.remove_folder(id);
        }
    }

    /// A folder that can't go now (a file open) stays marked, and goes on the next start.
    fn remove_folder(&self, id: Uuid) {
        if let Err(e) = tombstone::remove(&self.root.join(id.to_string())) {
            log::warn!("meeting {id} folder not deleted yet: {:?}", e.kind());
        }
    }

    fn release(&mut self, id: Uuid) {
        self.sessions.retain(|s| s.id != id);
        self.taken.retain(|t| *t != id);
        self.failed.retain(|t| *t != id);
        self.waiting.retain(|(t, _)| *t != id);
        self.trying.retain(|t| *t != id);
        self.troubles.retain(|(t, _)| *t != id);
        self.forget_approval(id);
    }
}
