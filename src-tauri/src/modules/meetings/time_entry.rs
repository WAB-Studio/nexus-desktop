//! RF-44: a recorded meeting's time in TimeLog. Which project it goes to is guessed from its title, its people,
//! past meetings with the same people and the person's TimeLog projects; a doubtful guess waits in the Inbox. Time
//! the tracker already counted in the meeting app is relabelled, not added again. Only the title, the start, the
//! length, the project and that counted time leave the PC: never the transcript or who was there.

use std::collections::HashMap;
use std::time::{Duration, SystemTime};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use super::detect::MeetingApp;
use crate::core::command::Command;
use crate::modules::timelog;
use crate::modules::timelog::event::{Activity, ActivityEvent};

/// TimeLog's block of time from Nexus (`kind` meeting or study), once per command id.
pub const ACTION: &str = "log_block";

/// A guess this many points ahead of the next one is sure: a project named in the title (2), or most of the same
/// people as a past meeting filed there (up to 2).
const SURE: f64 = 2.0;
const MARGIN: f64 = 1.0;

/// A recorded meeting's time, as kept on the PC until it reaches TimeLog. `project` is `None` while it waits for
/// the person in the Inbox, with `candidates` best first.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub meeting: Uuid,
    pub title: String,
    pub started_at_ms: u64,
    pub duration_ms: u64,
    /// What the tracker already counted in the meeting app during the meeting.
    pub tracked_seconds: u64,
    /// Never sent: only to place later meetings with the same people.
    pub people: Vec<String>,
    pub candidates: Vec<Project>,
    pub project: Option<Project>,
}

/// One of the person's TimeLog projects, as `list_projects` names it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Guess {
    Sure(Project),
    /// Every project, the likelier first.
    Unsure(Vec<Project>),
}

/// `projects`: the person's TimeLog projects; nothing outside them is ever proposed. `past`: earlier filed meetings.
pub fn guess(title: &str, people: &[String], past: &[Entry], projects: &[Project]) -> Guess {
    let said = words(title);
    let mut score: HashMap<&str, f64> = HashMap::new();
    for project in projects {
        let named = words(&project.name);
        if !named.is_empty() && named.iter().all(|w| said.contains(w)) {
            *score.entry(&project.id).or_default() += 2.0;
        } else if named.iter().any(|w| w.len() >= 4 && said.contains(w)) {
            *score.entry(&project.id).or_default() += 1.0;
        }
    }
    let mut by_people: HashMap<&str, f64> = HashMap::new();
    for entry in past {
        let (Some(project), false) = (&entry.project, people.is_empty()) else {
            continue;
        };
        let shared = people.iter().filter(|p| entry.people.contains(p)).count();
        if shared > 0 && projects.iter().any(|p| p.id == project.id) {
            *by_people.entry(&project.id).or_default() += 2.0 * shared as f64 / people.len() as f64;
        }
    }
    for (project, points) in by_people {
        *score.entry(project).or_default() += points.min(2.0);
    }
    let mut ranked: Vec<&Project> = projects.iter().collect();
    let points = |p: &Project| score.get(p.id.as_str()).copied().unwrap_or_default();
    ranked.sort_by(|a, b| points(b).total_cmp(&points(a)));
    let (best, next) = (
        ranked.first().map_or(0.0, |p| points(p)),
        ranked.get(1).map_or(0.0, |p| points(p)),
    );
    match ranked.first() {
        Some(project) if best >= SURE && best - next >= MARGIN => Guess::Sure((*project).clone()),
        _ => Guess::Unsure(ranked.into_iter().cloned().collect()),
    }
}

fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}

/// How long the tracker saw the meeting app in front during `[from, to)`: that time is already in TimeLog's day.
pub fn tracked(
    events: &[ActivityEvent],
    app: MeetingApp,
    from: SystemTime,
    to: SystemTime,
) -> Duration {
    events
        .iter()
        .filter(|e| match &e.activity {
            Activity::Window {
                app: process,
                title,
                url,
            } => {
                MeetingApp::of(process) == Some(app)
                    && (app != MeetingApp::Meet
                        || url
                            .as_deref()
                            .is_some_and(|u| u.contains("meet.google.com"))
                        || title.contains("Meet"))
            }
            Activity::Afk => false,
        })
        .filter_map(|e| e.end.min(to).duration_since(e.start.max(from)).ok())
        .sum()
}

/// One command per meeting, whatever the project: sending it again never counts it twice.
pub fn command(entry: &Entry, project: &Project) -> Command {
    let started =
        DateTime::<Utc>::from_timestamp_millis(entry.started_at_ms as i64).unwrap_or_default();
    let seconds = entry.duration_ms / 1000;
    Command {
        id: Uuid::new_v5(&entry.meeting, b"timelog.log_block.meeting"),
        module: timelog::ID.into(),
        action: ACTION.into(),
        payload: json!({
            "kind": "meeting",
            "title": entry.title,
            "start": started.to_rfc3339(),
            "durationSeconds": seconds,
            "projectId": project.id,
            "trackedSeconds": entry.tracked_seconds.min(seconds),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    impl From<&str> for Project {
        fn from(name: &str) -> Self {
            Project {
                id: format!("id-{name}"),
                name: name.into(),
            }
        }
    }

    fn past(people: &[&str], project: &str) -> Entry {
        Entry {
            meeting: Uuid::new_v4(),
            title: String::new(),
            started_at_ms: 0,
            duration_ms: 0,
            tracked_seconds: 0,
            people: people.iter().map(|p| p.to_string()).collect(),
            candidates: Vec::new(),
            project: Some(project.into()),
        }
    }

    fn projects() -> Vec<Project> {
        vec!["Acme".into(), "Internal".into(), "Corresur".into()]
    }

    #[test]
    fn the_title_or_the_same_people_make_a_sure_guess_and_nothing_else_does() {
        assert_eq!(
            guess("Acme launch sync", &[], &[], &projects()),
            Guess::Sure("Acme".into())
        );
        let people = vec!["Maria".to_string(), "Juan".to_string()];
        let history = [
            past(&["Maria", "Juan"], "Corresur"),
            past(&["Pedro"], "Acme"),
        ];
        assert_eq!(
            guess("Weekly", &people, &history, &projects()),
            Guess::Sure("Corresur".into())
        );
        // A project outside the person's TimeLog list is never proposed, and a bare title is a doubt.
        let gone = [past(&["Maria", "Juan"], "Old client")];
        assert!(matches!(
            guess("Weekly", &people, &gone, &projects()),
            Guess::Unsure(_)
        ));
        // Title and people disagree: the person decides, the likelier first.
        let Guess::Unsure(ranked) = guess("Acme sync", &people, &history, &projects()) else {
            panic!("a tie is not sure");
        };
        assert_eq!(ranked.len(), 3);
    }

    #[test]
    fn only_the_meeting_apps_time_inside_the_meeting_counts_as_tracked() {
        let at = |s: u64| SystemTime::UNIX_EPOCH + Duration::from_secs(s);
        let window = |app: &str, title: &str, start, end| ActivityEvent {
            id: Uuid::new_v4(),
            start: at(start),
            end: at(end),
            activity: Activity::Window {
                app: app.into(),
                title: title.into(),
                url: None,
            },
        };
        let events = [
            window("ms-teams.exe", "Call", 50, 200),
            window("code.exe", "main.rs", 200, 260),
            window("ms-teams.exe", "Call", 260, 400),
            window("chrome.exe", "Docs", 100, 120),
        ];
        let seen = tracked(&events, MeetingApp::Teams, at(100), at(300));
        assert_eq!(seen, Duration::from_secs(100 + 40));
        assert_eq!(
            tracked(&events, MeetingApp::Meet, at(100), at(300)),
            Duration::ZERO
        );
    }

    #[test]
    fn the_command_is_one_per_meeting_and_carries_no_people() {
        let mut entry = past(&["Maria"], "Acme");
        entry.title = "Acme sync".into();
        entry.duration_ms = 1_800_500;
        entry.tracked_seconds = 9_999;
        let first = command(&entry, &"Acme".into());
        let corrected = command(&entry, &"Internal".into());
        assert_eq!(first.id, corrected.id);
        assert_eq!(first.payload["kind"], "meeting");
        assert_eq!(first.payload["projectId"], "id-Acme");
        assert_eq!(first.payload["durationSeconds"], 1800);
        assert_eq!(first.payload["trackedSeconds"], 1800);
        assert!(!first.payload.to_string().contains("Maria"));
    }
}
