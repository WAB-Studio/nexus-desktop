//! RF-27: which meeting app is in a call, from what the OS reports. A desktop app is in a call
//! while it captures the microphone; a browser counts as Meet only with a Meet window open.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::ports::app_probe::{AppSnapshot, ProcessInfo};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MeetingApp {
    Meet,
    Teams,
    Zoom,
    Slack,
    Discord,
}

const APPS: [MeetingApp; 5] = [
    MeetingApp::Meet,
    MeetingApp::Teams,
    MeetingApp::Zoom,
    MeetingApp::Slack,
    MeetingApp::Discord,
];

impl MeetingApp {
    fn processes(self) -> &'static [&'static str] {
        match self {
            Self::Meet => &["chrome", "msedge", "firefox", "brave", "opera", "vivaldi"],
            Self::Teams => &["ms-teams", "teams"],
            Self::Zoom => &["zoom"],
            Self::Slack => &["slack"],
            Self::Discord => &["discord", "discordptb", "discordcanary"],
        }
    }

    fn of(process: &str) -> Option<Self> {
        let name = process.to_lowercase();
        let name = name.trim_end_matches(".exe");
        APPS.into_iter().find(|app| app.processes().contains(&name))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedMeeting {
    pub app: MeetingApp,
    /// Root of the app's process tree: the per-process capture includes all its children.
    pub process_id: u32,
    pub title: String,
    /// False for a browser using the mic with no Meet window in front: it keeps an ongoing Meet
    /// alive (the user switched tabs) but doesn't start a new one.
    pub recognized: bool,
}

/// Process trees that use the mic, attributed to the meeting app they belong to.
pub fn detect(snapshot: &AppSnapshot) -> Vec<DetectedMeeting> {
    let by_pid: HashMap<u32, &ProcessInfo> =
        snapshot.processes.iter().map(|p| (p.pid, p)).collect();
    let mut found: Vec<DetectedMeeting> = Vec::new();
    for &pid in &snapshot.mic_users {
        let Some((app, root)) = app_root(pid, &by_pid) else {
            continue;
        };
        if found.iter().any(|m| m.process_id == root) {
            continue;
        }
        let titles: Vec<&str> = snapshot
            .windows
            .iter()
            .filter(|w| app_root(w.pid, &by_pid) == Some((app, root)))
            .map(|w| w.title.as_str())
            .collect();
        let title = match app {
            MeetingApp::Meet => titles.into_iter().find(|t| is_meet_call(t)),
            _ => titles.into_iter().next(),
        };
        found.push(DetectedMeeting {
            app,
            process_id: root,
            recognized: app != MeetingApp::Meet || title.is_some(),
            title: title.unwrap_or_default().to_string(),
        });
    }
    found
}

/// In a call, Meet titles its tab "Meet - abc-defg-hij" (or with an en dash).
fn is_meet_call(title: &str) -> bool {
    title.starts_with("Meet - ") || title.starts_with("Meet – ")
}

/// The meeting app `pid` belongs to (itself or an ancestor, e.g. Chrome's audio service or a
/// WebView2 under Teams) and the topmost process of that app, as the reference app does.
fn app_root(pid: u32, by_pid: &HashMap<u32, &ProcessInfo>) -> Option<(MeetingApp, u32)> {
    // Bounded: parent ids can be reused and form a cycle.
    let ancestry = || {
        std::iter::successors(by_pid.get(&pid).copied(), |p| {
            by_pid.get(&p.parent).copied().filter(|up| up.pid != p.pid)
        })
        .take(64)
    };
    let owner = ancestry().find(|p| MeetingApp::of(&p.name).is_some())?;
    let app = MeetingApp::of(&owner.name)?;
    let root = ancestry()
        .skip_while(|p| p.pid != owner.pid)
        .take_while(|p| MeetingApp::of(&p.name) == Some(app))
        .last()?;
    Some((app, root.pid))
}
