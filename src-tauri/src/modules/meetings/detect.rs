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
    /// Any other app, recorded from the Meetings view by hand; never detected.
    Other,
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
            Self::Other => &[],
        }
    }

    pub fn of(process: &str) -> Option<Self> {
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

/// Whether the person may be in a call, for what must never come up in one. Wider than `detect`, which names what would be
/// recorded: any program but Nexus (`own`) that hears the microphone, or a call only listened to, which is a Meet window or
/// a meeting app of its own among the `players` of sound. A browser that plays one is no sign: it may be music.
pub fn maybe_in_call(snapshot: &AppSnapshot, players: &[u32], own: u32) -> bool {
    let by_pid: HashMap<u32, &ProcessInfo> =
        snapshot.processes.iter().map(|p| (p.pid, p)).collect();
    snapshot.mic_users.iter().any(|&pid| pid != own)
        || snapshot.windows.iter().any(|w| is_meet_call(&w.title))
        || players
            .iter()
            .any(|&pid| app_root(pid, &by_pid).is_some_and(|(app, _)| app != MeetingApp::Meet))
}

/// Ticks in a row Discord must hold the microphone before it counts as a call.
const DISCORD_STEADY_TICKS: u32 = 3;

/// RF-27: Discord opens the microphone outside calls too, so it starts a meeting only after holding it for several
/// ticks in a row, and never from a text channel's window: a missed call is better than a false "Record?".
/// Like a browser without Meet, an unconfirmed Discord still keeps a call it already had alive.
#[derive(Default)]
pub struct DiscordGate(HashMap<u32, u32>);

impl DiscordGate {
    pub fn apply(&mut self, seen: &mut [DetectedMeeting]) {
        let mut streaks = HashMap::new();
        for meeting in seen.iter_mut().filter(|m| m.app == MeetingApp::Discord) {
            let streak = self.0.get(&meeting.process_id).copied().unwrap_or(0) + 1;
            streaks.insert(meeting.process_id, streak);
            meeting.recognized &=
                streak >= DISCORD_STEADY_TICKS && !is_text_channel(&meeting.title);
        }
        self.0 = streaks;
    }
}

/// Discord titles a text channel's window "#channel | Server - Discord" (or "Discord | #channel | Server").
fn is_text_channel(title: &str) -> bool {
    title.starts_with('#') || title.contains("| #")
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ports::app_probe::WindowInfo;

    #[test]
    fn what_may_be_a_call_is_wider_than_what_is_recorded() {
        const NEXUS: u32 = 7;
        let program = |pid, name: &str| ProcessInfo {
            pid,
            parent: 0,
            name: name.into(),
        };
        let quiet = AppSnapshot {
            processes: vec![program(8, "chrome.exe"), program(9, "Zoom.exe")],
            mic_users: vec![NEXUS],
            ..AppSnapshot::default()
        };
        // Hey Nexus listens, and the browser plays music.
        assert!(!maybe_in_call(&quiet, &[8], NEXUS));
        assert!(maybe_in_call(&quiet, &[9], NEXUS), "only listened to");
        let mut meet = quiet.clone();
        meet.windows.push(WindowInfo {
            pid: 8,
            title: "Meet - abc-defg-hij".into(),
        });
        assert!(maybe_in_call(&meet, &[], NEXUS), "Meet, no microphone");
        let mut unknown = quiet;
        unknown.mic_users.push(12);
        assert!(maybe_in_call(&unknown, &[], NEXUS), "an unknown program");
    }
}
