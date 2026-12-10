//! Where every recording starts (RF-27: only from the user's click). From the Meetings view: "the others" as
//! a program or all audio, "me" as a microphone or none, and Deepgram's language; detection doesn't end it,
//! only Stop does. From a detected call: its app's audio. Also pausing a recording.

use std::fs;
use std::sync::Arc;

use uuid::Uuid;

use super::{MeetingError, Meetings};
use crate::modules::meetings::defaults::{self, Defaults};
use crate::modules::meetings::detect::{DetectedMeeting, MeetingApp};
use crate::modules::meetings::manifest::{self, Manifest};
use crate::modules::meetings::meter::Level;
use crate::modules::meetings::recorder::{Channel, Levels, Recording};
use crate::modules::meetings::sources::{Mic, Others, Source};
use crate::modules::meetings::state::{MeetingState, Session};

/// Deepgram languages the view offers; any other choice mixes Spanish and English.
pub const LANGUAGES: [&str; 2] = ["es", "en"];

impl Meetings {
    /// Starts recording `others` with `mic` (`None`: no microphone), remembered for the next time.
    pub fn start(
        &mut self,
        others: Others,
        mic: Option<Mic>,
        language: Option<String>,
    ) -> Result<Uuid, MeetingError> {
        let (app, title) = match &others {
            Others::All => (MeetingApp::Other, String::new()),
            Others::Program(s) => (
                MeetingApp::of(&s.name).unwrap_or(MeetingApp::Other),
                s.title.clone(),
            ),
        };
        let mut session = Session::detected(&DetectedMeeting {
            app,
            process_id: others.process_id(),
            title,
            recognized: true,
        });
        session.manual = true;
        let language = language.filter(|l| LANGUAGES.contains(&l.as_str()));
        session.ask()?;
        let id = session.id;
        self.sessions.push(session);
        let index = self.sessions.len() - 1;
        let chosen = Defaults::chosen(&others, mic.as_ref(), language.clone());
        if let Err(e) = self.record(index, others, mic, language) {
            self.sessions.pop();
            return Err(e);
        }
        if let Err(e) = defaults::save(&self.root, &chosen) {
            log::warn!("the recorder's choices not remembered: {:?}", e.kind());
        }
        Ok(id)
    }

    pub fn pause(&mut self, id: Uuid, paused: bool) -> Result<(), MeetingError> {
        let recording = self
            .sessions
            .iter_mut()
            .filter(|s| s.id == id)
            .find_map(|s| match &mut s.state {
                MeetingState::Recording(r) => Some(r),
                _ => None,
            });
        recording
            .ok_or(MeetingError::NotRecording(id))?
            .set_paused(paused);
        Ok(())
    }

    /// "Record" on a detected call: its app's audio, with the microphone remembered.
    pub(super) fn record_detected(&mut self, index: usize) -> Result<(), MeetingError> {
        let session = &self.sessions[index];
        let app = serde_json::to_value(session.app).expect("apps serialize as strings");
        let others = Others::Program(Source {
            process_id: session.process_id,
            name: app.as_str().unwrap_or_default().to_string(),
            title: session.title.clone(),
        });
        let remembered = defaults::load(&self.root);
        // Settings › Meetings › Deepgram's language wins; else the recorder's last one.
        let language = self
            .language
            .clone()
            .or(remembered.language)
            .filter(|l| LANGUAGES.contains(&l.as_str()));
        self.record(index, others, remembered.mic(), language)
    }

    /// `language`: Deepgram's, `None` mixed.
    fn record(
        &mut self,
        index: usize,
        others: Others,
        mic: Option<Mic>,
        language: Option<String>,
    ) -> Result<(), MeetingError> {
        let session = &mut self.sessions[index];
        let dir = self.root.join(session.id.to_string());
        fs::create_dir_all(&dir)?;
        let manifest = Manifest {
            id: session.id,
            app: session.app,
            title: session.title.clone(),
            process_id: session.process_id,
            started_at_ms: manifest::now_ms(),
            ended_at_ms: None,
            server: None,
            language,
            paused_ms: 0,
        };
        manifest::write(&dir, &manifest)?;
        self.store.begin(&manifest::new_meeting(&manifest))?;
        let tap = self
            .live
            .as_ref()
            .and_then(|live| live(session.id, session.app));
        let levels = self.levels.clone().map(|on_level| {
            let id = session.id;
            let levels: Levels = Arc::new(move |channel: Channel, rms: f32, peak: f32| {
                on_level(Level {
                    meeting: Some(id),
                    channel: channel.name(),
                    rms,
                    peak,
                });
            });
            levels
        });
        let recording = Recording::start(dir, &self.capture, others, mic, tap, levels);
        Ok(session.record(recording)?)
    }
}
