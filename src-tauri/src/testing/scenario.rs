//! `set_scenario`: each scenario is a whole state of the fakes, Claude and the meetings, not a change on top of the
//! previous one.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::fakes::{self, Fakes};
use crate::adapters::claude::ClaudeInterpreter;
use crate::modules::meetings::detect::{DetectedMeeting, MeetingApp};

/// What the Inbox view listens to (T06): `null` means "read the list again".
const INBOX_CHANGED: &str = "inbox-changed";

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scenario {
    /// Every app on its fake, all answering.
    Fake,
    /// HomeFund's Inbox has 3 deliveries.
    #[serde(rename = "inbox_3")]
    Inbox3,
    HomefundDown,
    /// No app and no Claude answer.
    Offline,
    NoClaudeSession,
    /// Zoom and Teams in a call at once.
    TwoMeetings,
}

pub fn apply<R: Runtime>(
    app: &AppHandle<R>,
    fakes: &Fakes,
    scenario: Scenario,
) -> Vec<DetectedMeeting> {
    let all: Vec<&str> = fakes::names().collect();
    let down: &[&str] = match scenario {
        Scenario::HomefundDown => &["homefund"],
        Scenario::Offline => &all,
        _ => &[],
    };
    fakes.set(down, scenario == Scenario::Inbox3);
    let _ = app.emit(INBOX_CHANGED, ());
    let reachable = !matches!(scenario, Scenario::Offline | Scenario::NoClaudeSession);
    app.state::<ClaudeInterpreter>().set_reachable(reachable);
    if scenario != Scenario::TwoMeetings {
        return Vec::new();
    }
    // Nexus's own process: its loopback records silence, and nothing outside Nexus is captured but the mic.
    let meeting = |app, title: &str| DetectedMeeting {
        app,
        process_id: std::process::id(),
        title: title.into(),
        recognized: true,
    };
    vec![
        meeting(MeetingApp::Zoom, "Test meeting A"),
        meeting(MeetingApp::Teams, "Test meeting B"),
    ]
}
