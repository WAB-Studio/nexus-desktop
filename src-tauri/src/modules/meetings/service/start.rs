//! Where every recording starts (RF-27: only from the user's click). From the Meetings view: "the others" as
//! a program or all audio, "me" as a microphone or none; detection doesn't end it, only Stop does. From a detected call: its app's audio. From the Chrome extension's icon: its tab (RF-75). Also pausing a recording.

use std::fs;
use std::sync::Arc;

use uuid::Uuid;

use super::{MeetingError, Meetings};
use crate::modules::meetings::defaults::{self, Defaults};
use crate::modules::meetings::detect::{DetectedMeeting, MeetingApp};
use crate::modules::meetings::discord::guess_server;
use crate::modules::meetings::manifest::{self, Manifest};
use crate::modules::meetings::meter::Level;
use crate::modules::meetings::recorder::{Channel, Levels, Recording};
use crate::modules::meetings::sources::{Mic, Others, Source};
use crate::modules::meetings::state::{MeetingState, Session};
use crate::ports::audio::AudioCapture;

/// Deepgram languages the view offers; any other choice mixes Spanish and English.
pub const LANGUAGES: [&str; 2] = ["es", "en"];

impl Meetings {
    /// Starts recording `others` with `mic` (`None`: no microphone), remembered for the next time.
    pub fn start(&mut self, others: Others, mic: Option<Mic>) -> Result<Uuid, MeetingError> {
        // One click, one recording (R5-17): a start of a source a recording started from the view already hears
        // (a double click, a second click before the card shows it recording) is that recording. Another source is
        // another meeting (RF-29: "Record another").
        if let Some(running) = self.sessions.iter().find(|s| {
            s.manual
                && matches!(&s.state, MeetingState::Recording(r) if r.others.source() == others.source())
        }) {
            return Ok(running.id);
        }
        // No title: never a window's or a tab's. The view names it after its app or "Meeting <when>" until renamed.
        let (app, title) = match &others {
            Others::All => (MeetingApp::Other, String::new()),
            Others::Program(s) => (
                MeetingApp::of(&s.name).unwrap_or(MeetingApp::Other),
                String::new(),
            ),
            Others::Tab(t) => (t.app, String::new()),
        };
        let mut session = Session::detected(&DetectedMeeting {
            app,
            process_id: others.process_id(),
            title,
            recognized: true,
        });
        session.manual = true;
        session.ask()?;
        let id = session.id;
        self.sessions.push(session);
        let index = self.sessions.len() - 1;
        let chosen = Defaults::chosen(&others, mic.as_ref());
        let tab = matches!(others, Others::Tab(_));
        if let Err(e) = self.record(index, others, mic) {
            self.sessions.pop();
            return Err(e);
        }
        // A tab is never a choice of the view's picker: the choices stay as they were.
        if !tab && let Err(e) = defaults::save(&self.root, &chosen) {
            log::warn!("the recorder's choices not remembered: {:?}", e.kind());
        }
        Ok(id)
    }

    /// Test mode (RNF-07): recordings started from now on, and the meters, hear `fake` instead of the PC; `None`
    /// goes back to the real devices.
    pub fn set_test_capture(&mut self, fake: Option<Arc<dyn AudioCapture>>) {
        self.test_capture = fake;
        self.real_meters = false;
    }

    /// Test mode: the view's meters hear the PC's real microphone and audio, so a tester can see them move;
    /// recordings keep hearing the fake audio. The meters only measure: nothing is kept or sent.
    pub fn set_real_meters(&mut self, real: bool) {
        self.real_meters = real;
    }

    /// What the view's meters open now.
    pub fn meter_capture(&self) -> Arc<dyn AudioCapture> {
        if self.real_meters {
            self.capture.clone()
        } else {
            self.capture()
        }
    }

    /// What a recording or a meter opens now.
    pub fn capture(&self) -> Arc<dyn AudioCapture> {
        self.test_capture
            .clone()
            .unwrap_or_else(|| self.capture.clone())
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
        log::info!(
            "meeting {id}: {}",
            if paused { "paused" } else { "resumed" }
        );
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
            window: String::new(),
            playing: true,
        });
        self.record(index, others, defaults::load(&self.root).mic())
    }

    /// In the Meetings language, the only one (`None` mixed).
    fn record(
        &mut self,
        index: usize,
        others: Others,
        mic: Option<Mic>,
    ) -> Result<(), MeetingError> {
        let capture = self.capture();
        let test = self.test_capture.is_some();
        let language = self
            .language
            .clone()
            .filter(|l| LANGUAGES.contains(&l.as_str()));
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
            server: (session.app == MeetingApp::Discord)
                .then(|| guess_server(&session.title))
                .flatten(),
            language,
            paused_ms: 0,
            pauses: Vec::new(),
            test,
        };
        // A full disk or a store error here leaves nothing behind: a manifest without an end would be offered for
        // recovery on the next start, though nothing was recorded.
        let begun = manifest::write(&dir, &manifest)
            .map_err(MeetingError::from)
            .and_then(|()| Ok(self.store.begin(&manifest::new_meeting(&manifest))?));
        if let Err(e) = begun {
            log::warn!("meeting {}: recording not started: {e}", session.id);
            if let Err(gone) = fs::remove_dir_all(&dir) {
                log::warn!(
                    "meeting {}: its empty folder not deleted: {:?}",
                    session.id,
                    gone.kind()
                );
            }
            return Err(e);
        }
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
        // RF-67: what records, never a window's title.
        log::info!(
            "meeting {}: recording started ({:?}, {}, {}, test {test})",
            session.id,
            session.app,
            match &others {
                Others::All => "all audio",
                Others::Program(_) => "one program",
                Others::Tab(_) => "a Chrome tab",
            },
            if mic.is_some() {
                "with a microphone"
            } else {
                "no microphone"
            }
        );
        let recording = Recording::start(dir, &capture, others, mic, tap, levels);
        Ok(session.record(recording)?)
    }
}
