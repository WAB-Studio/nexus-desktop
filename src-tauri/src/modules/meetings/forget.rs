//! RNF-07: what a test run records (the `two_meetings` scenario) never stays among the person's meetings. Every
//! recording started while the test MCP was on, from `since` (the run's start), goes with its folder and its rows on `reset`,
//! when the test MCP stops and, after a run the app quit in the middle of, on the next start. Real calls aren't
//! detected during a run, so whatever started in it is the test's.

use std::fs;
use std::path::{Path, PathBuf};

use uuid::Uuid;

use super::manifest;
use super::service::Meetings;
use super::state::{MeetingState, Session};
use crate::ports::meeting_store::MeetingStore;

impl Meetings {
    /// Stops the run's recordings, drops what is followed of them and deletes their folders.
    pub fn forget_since(&mut self, since: u64) {
        let (gone, kept): (Vec<Session>, Vec<Session>) = std::mem::take(&mut self.sessions)
            .into_iter()
            .partition(|s| folder(s).is_some_and(|dir| started_since(&dir, since)));
        self.sessions = kept;
        let ids: Vec<Uuid> = gone.iter().map(|s| s.id).collect();
        for mut session in gone {
            let _ = session.stop(); // a recording lets go of its files before they are deleted
        }
        self.servers.retain(|(id, _)| !ids.contains(id));
        self.taken.retain(|id| !ids.contains(id));
        self.unfinished.retain(|(_, m)| m.started_at_ms < since);
        self.ask_again();
        remove_since(&self.root, self.store.as_ref(), since);
    }
}

/// Deletes every recording under `root` started at or after `since`: its rows and its folder.
pub fn remove_since(root: &Path, store: &dyn MeetingStore, since: u64) {
    for (dir, m) in manifest::all(root) {
        if m.started_at_ms < since {
            continue;
        }
        if let Err(e) = store.delete(m.id) {
            log::warn!("test meeting {} not deleted from the store: {e}", m.id);
        }
        if let Err(e) = fs::remove_dir_all(&dir) {
            log::warn!("test meeting {} not deleted: {:?}", m.id, e.kind());
        }
    }
}

fn folder(session: &Session) -> Option<PathBuf> {
    match &session.state {
        MeetingState::Recording(r) => Some(r.dir().to_path_buf()),
        MeetingState::Processing { dir } | MeetingState::Ready { dir } => Some(dir.clone()),
        MeetingState::Detected | MeetingState::Asking => None,
    }
}

fn started_since(dir: &Path, since: u64) -> bool {
    manifest::read(dir).is_ok_and(|m| m.started_at_ms >= since)
}
