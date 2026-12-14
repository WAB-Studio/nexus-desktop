//! RF-30 with "ask me first": a group of meetings handed out to process waits, still taken, until the
//! person approves paying Deepgram for it.

use uuid::Uuid;

use super::{MeetingError, Meetings};

impl Meetings {
    /// The group stays handed out (no tick takes it again) until one of its meetings is approved.
    pub fn hold(&mut self, group: Vec<Uuid>) {
        self.awaiting.push(group);
    }

    pub fn is_awaiting(&self, id: Uuid) -> bool {
        self.awaiting.iter().any(|group| group.contains(&id))
    }

    pub fn is_approved(&self, id: Uuid) -> bool {
        self.approved.contains(&id)
    }

    /// Approves the whole group the meeting waits with (they are decided together, RF-29); the next tick
    /// hands it out again.
    pub fn approve(&mut self, id: Uuid, summarise: bool) -> Result<(), MeetingError> {
        let index = self
            .awaiting
            .iter()
            .position(|group| group.contains(&id))
            .ok_or(MeetingError::WrongAnswer(id))?;
        let group = self.awaiting.remove(index);
        self.taken.retain(|t| !group.contains(t));
        self.summarise.extend(group.iter().map(|&m| (m, summarise)));
        self.approved.extend(group);
        Ok(())
    }

    /// What the person chose for it when approving, if it was approved.
    pub fn summarise_choice(&self, id: Uuid) -> Option<bool> {
        self.summarise
            .iter()
            .find(|(m, _)| *m == id)
            .map(|&(_, s)| s)
    }

    pub(super) fn forget_approval(&mut self, id: Uuid) {
        self.approved.retain(|a| *a != id);
        self.summarise.retain(|(m, _)| *m != id);
        for group in &mut self.awaiting {
            group.retain(|a| *a != id);
        }
        self.awaiting.retain(|group| !group.is_empty());
    }
}
