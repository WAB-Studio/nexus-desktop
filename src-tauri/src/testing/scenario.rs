//! `set_scenario`: each scenario is a whole state of the fakes, Claude and the meetings, not a change on top of the
//! previous one.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::FakeClaude;
use super::fakes::studyaid::Refuses;
use super::fakes::{self, Fakes};
use super::studyaid;
use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::claude::runner::Runner;
use crate::modules::homefund::runtime::INBOX_CHANGED;
use crate::modules::meetings::detect::{DetectedMeeting, MeetingApp};
use crate::modules::meetings::manifest::Manifest;
use crate::modules::studyaid::work::Work;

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
    /// studyAid's server does not answer.
    StudyaidDown,
    /// It no longer takes this version of Nexus.
    StudyaidOutdated,
    /// The account is not a student's.
    StudyaidNotInvited,
    /// Its pending work runs, which the others leave waiting.
    StudyaidWork,
    /// The student's Claude plan is at its limit: only studyAid's agents say so.
    ClaudeUsageLimit,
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
        Scenario::StudyaidDown => &["studyaid"],
        Scenario::Offline => &all,
        _ => &[],
    };
    fakes.set(down, scenario == Scenario::Inbox3);
    fakes.refuse_studyaid(match scenario {
        Scenario::StudyaidOutdated => Some(Refuses::Outdated),
        Scenario::StudyaidNotInvited => Some(Refuses::NotInvited),
        _ => None,
    });
    studyaid::look_again(app);
    app.state::<Arc<Runner>>().pretend(Some(match scenario {
        Scenario::ClaudeUsageLimit => FakeClaude::Limited,
        Scenario::NoClaudeSession => FakeClaude::SignedOut,
        Scenario::Offline => FakeClaude::Offline,
        _ => FakeClaude::Answers,
    }));
    if let Some(work) = app.try_state::<Arc<Work>>() {
        work.test(scenario == Scenario::StudyaidWork);
    }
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
