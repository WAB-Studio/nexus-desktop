//! `set_scenario`: each scenario is a whole state of the fakes, Claude and the meetings, not a change on top of the
//! previous one.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::fakes::{self, Fakes};
use crate::adapters::claude::ClaudeInterpreter;
use crate::modules::homefund::runtime::INBOX_CHANGED;
use crate::modules::meetings::detect::{DetectedMeeting, MeetingApp};
use crate::modules::meetings::manifest::Manifest;

/// The calls `two_meetings` reports. Real calls aren't detected during a run, so these are its only recordings.
const MEETINGS: [(MeetingApp, &str); 2] = [
    (MeetingApp::Zoom, "Test meeting A"),
    (MeetingApp::Teams, "Test meeting B"),
];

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
    /// Every call to the fake Google Drive fails as unreachable (RF-66).
    DriveDown,
}

pub fn apply<R: Runtime>(
    app: &AppHandle<R>,
    fakes: &Fakes,
    scenario: Scenario,
) -> Vec<DetectedMeeting> {
    let all: Vec<&str> = fakes::names().collect();
    let down: &[&str] = match scenario {
        Scenario::HomefundDown => &["homefund"],
        Scenario::DriveDown => &["drive"],
        Scenario::Offline => &all,
        _ => &[],
    };
    fakes.set(down, scenario == Scenario::Inbox3);
    // The Inbox view reads its list again.
    let _ = app.emit(INBOX_CHANGED, ());
    let claude = app.state::<ClaudeInterpreter>();
    match scenario {
        Scenario::Offline => claude.set_offline(),
        _ => claude.set_reachable(scenario != Scenario::NoClaudeSession),
    }
    if scenario != Scenario::TwoMeetings {
        return Vec::new();
    }
    // Nexus's own process; a run records only the fake audio (`audio::ToneCapture`), never the PC's.
    MEETINGS
        .iter()
        .map(|&(app, title)| DetectedMeeting {
            app,
            process_id: std::process::id(),
            title: title.into(),
            recognized: true,
        })
        .collect()
}

/// Whether a test run recorded it, whenever that was: it is never processed outside a run and never kept.
pub fn recorded(manifest: &Manifest) -> bool {
    manifest.test
        || MEETINGS
            .iter()
            .any(|&(app, title)| manifest.app == app && manifest.title == title)
}
