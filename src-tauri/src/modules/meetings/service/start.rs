//! Recording started from the Meetings view (RF-27: still only from the user's click): any app's
//! window as "the others", a chosen microphone and Deepgram's language. Detection doesn't end it;
//! only Stop does. Also pausing a recording.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{MeetingError, Meetings};
use crate::modules::meetings::detect::{DetectedMeeting, MeetingApp};
use crate::modules::meetings::state::{MeetingState, Session};
use crate::ports::app_probe::AppSnapshot;

/// Deepgram languages the view offers; any other choice mixes Spanish and English.
pub const LANGUAGES: [&str; 2] = ["es", "en"];

/// A window whose app's audio can be recorded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Source {
    pub process_id: u32,
    /// The executable without `.exe` (`brave`).
    pub name: String,
    pub title: String,
}

/// Every titled window but Nexus's own, by app name.
pub fn sources(snapshot: &AppSnapshot, own_pid: u32) -> Vec<Source> {
    let mut sources: Vec<Source> = snapshot
        .windows
        .iter()
        .filter(|w| w.pid != own_pid && !w.title.trim().is_empty())
        .filter_map(|w| {
            let process = snapshot.processes.iter().find(|p| p.pid == w.pid)?;
            let name = process
                .name
                .trim_end_matches(".exe")
                .trim_end_matches(".EXE");
            Some(Source {
                process_id: w.pid,
                name: name.to_string(),
                title: w.title.clone(),
            })
        })
        .collect();
    sources.sort_by_key(|s| (s.name.to_lowercase(), s.title.to_lowercase()));
    sources.dedup();
    sources
}

impl Meetings {
    /// Starts recording `source` with `mic` (a device id, `None` the default one).
    pub fn start(
        &mut self,
        source: &Source,
        mic: Option<String>,
        language: Option<String>,
    ) -> Result<Uuid, MeetingError> {
        let mut session = Session::detected(&DetectedMeeting {
            app: MeetingApp::of(&source.name).unwrap_or(MeetingApp::Other),
            process_id: source.process_id,
            title: source.title.clone(),
            recognized: true,
        });
        session.manual = true;
        let language = language.filter(|l| LANGUAGES.contains(&l.as_str()));
        session.ask()?;
        let id = session.id;
        self.sessions.push(session);
        let index = self.sessions.len() - 1;
        if let Err(e) = self.record(index, mic, language) {
            self.sessions.pop();
            return Err(e);
        }
        Ok(id)
    }

    pub fn pause(&mut self, id: Uuid, paused: bool) -> Result<(), MeetingError> {
        let recording = self.sessions.iter().find_map(|s| match &s.state {
            MeetingState::Recording(r) if s.id == id => Some(r),
            _ => None,
        });
        recording
            .ok_or(MeetingError::NotRecording(id))?
            .set_paused(paused);
        Ok(())
    }
}
