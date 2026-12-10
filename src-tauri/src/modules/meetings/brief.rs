//! RF-44: the context of a meeting about to be recorded, from the meetings already on this PC: the last ones of the
//! same series or with the same people, what is still pending from them, and words to look up related Nodex notes.
//! Nexus has no calendar, so it is offered when a call is detected (the "Record this meeting?" prompt).

use serde::Serialize;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;
use uuid::Uuid;

use super::model::{ActionState, Detail, ME};

/// How many earlier meetings the brief summarises.
pub const EARLIER: usize = 3;

/// Words every meeting app puts in its window titles: they say nothing about the meeting.
const NOISE: &[&str] = &[
    "meet",
    "meeting",
    "meetings",
    "zoom",
    "teams",
    "microsoft",
    "slack",
    "huddle",
    "discord",
    "call",
    "with",
    "the",
    "and",
    "for",
    "reunion",
    "llamada",
    "con",
    "los",
    "las",
    "del",
    "google",
    "chrome",
    "edge",
    "workplace",
];

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Brief {
    pub earlier: Vec<Earlier>,
    pub pending: Vec<Pending>,
    pub notes: Vec<NoteHit>,
}

impl Brief {
    pub fn is_empty(&self) -> bool {
        self.earlier.is_empty() && self.notes.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Earlier {
    pub id: Uuid,
    pub title: Option<String>,
    pub started_at_ms: u64,
    /// The summary shown, else its abstract.
    pub summary: Option<String>,
}

/// An action item still open in one of the earlier meetings.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pending {
    pub statement: String,
    pub owner: Option<String>,
    pub due_date: Option<String>,
}

/// A Nodex note found by its read-only search.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NoteHit {
    pub title: String,
    pub excerpt: Option<String>,
}

/// The brief from `past` (newest first): `app` and `title` are the detected call's, as `manifest::new_meeting`
/// writes a meeting's context. Notes are added by the caller.
pub fn brief(app: &str, title: &str, past: &[Detail]) -> Brief {
    let earlier: Vec<&Detail> = past
        .iter()
        .filter(|d| related(app, title, d))
        .take(EARLIER)
        .collect();
    Brief {
        pending: earlier.iter().flat_map(|d| open_actions(d)).collect(),
        earlier: earlier
            .iter()
            .map(|d| Earlier {
                id: d.listed.id,
                title: d.listed.title.clone(),
                started_at_ms: d.listed.started_at_ms,
                summary: d.summary.clone().or_else(|| d.listed.abstract_text.clone()),
            })
            .collect(),
        notes: Vec::new(),
    }
}

/// What to search Nodex for: the call's own words, else the title of the last related meeting.
pub fn note_query(title: &str, brief: &Brief) -> Option<String> {
    let own = words(title);
    if !own.is_empty() {
        return Some(own.join(" "));
    }
    brief.earlier.first().and_then(|e| e.title.clone())
}

/// Same series (recorded from the same app and window title), a person heard in it named in the title, or most
/// of the title's words shared with its title.
fn related(app: &str, title: &str, past: &Detail) -> bool {
    let own = words(title);
    if own.is_empty() {
        return false;
    }
    if past.listed.context == format!("{app} · {title}") {
        return true;
    }
    let folded = fold(title);
    let named = past
        .voices
        .iter()
        .filter(|(label, _)| label.as_str() != ME)
        .any(|(_, name)| !name.trim().is_empty() && folded.contains(&fold(name.trim())));
    if named {
        return true;
    }
    let theirs = words(past.listed.title.as_deref().unwrap_or_default());
    let shared = own.iter().filter(|w| theirs.contains(w)).count();
    shared * 2 > own.len().max(theirs.len())
}

fn open_actions(detail: &Detail) -> Vec<Pending> {
    detail
        .actions
        .iter()
        .enumerate()
        .filter_map(|(i, action)| {
            let progress = detail.action_progress.get(i);
            (progress.map_or(ActionState::Open, |p| p.state) == ActionState::Open).then(|| {
                Pending {
                    statement: action.statement.clone(),
                    owner: progress.and_then(|p| p.owner.clone()),
                    due_date: action.due_date.clone(),
                }
            })
        })
        .collect()
}

/// The title's meaningful words, folded.
fn words(title: &str) -> Vec<String> {
    fold(title)
        .split(|c: char| !c.is_alphanumeric() && c != '-')
        .map(|w| w.trim_matches('-'))
        .filter(|w| w.chars().count() > 2 && !NOISE.contains(w))
        .map(String::from)
        .collect()
}

/// Accents folded away and lowercased, so «Revisión» matches «revision».
fn fold(text: &str) -> String {
    text.nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::modules::meetings::model::{Action, ActionProgress, Evidence, Listed, Removable};

    fn meeting(
        context: &str,
        title: &str,
        voices: &[&str],
        actions: &[(&str, ActionState)],
    ) -> Detail {
        let evidence = Evidence {
            utterance_ordinal: 0,
            start_ms: 0,
            end_ms: 0,
            speaker_label: "ch0:speaker_0".into(),
            quoted_text: String::new(),
        };
        Detail {
            listed: Listed {
                id: Uuid::new_v4(),
                title: Some(title.into()),
                context: context.into(),
                started_at_ms: 0,
                duration_ms: None,
                language: "es".into(),
                archived: false,
                audio_removed: false,
                abstract_text: None,
                labels: Vec::new(),
                types: Vec::new(),
            },
            summary: Some(format!("Summary of {title}")),
            decisions: Vec::new(),
            actions: actions
                .iter()
                .map(|(statement, _)| Action {
                    statement: statement.to_string(),
                    due_date: None,
                    evidence: evidence.clone(),
                })
                .collect(),
            open_questions: Vec::new(),
            voices: voices
                .iter()
                .enumerate()
                .map(|(i, name)| (format!("ch0:speaker_{i}"), name.to_string()))
                .collect::<BTreeMap<_, _>>(),
            transcribed: None,
            summarised: None,
            action_progress: actions
                .iter()
                .enumerate()
                .map(|(i, (_, state))| ActionProgress {
                    ordinal: i as u32,
                    state: *state,
                    owner: None,
                })
                .collect(),
            summaries: Vec::new(),
            refusal: None,
            mended: Vec::new(),
            removable: Removable {
                audio: false,
                transcript: false,
            },
        }
    }

    #[test]
    fn a_brief_gathers_the_same_series_and_people_with_their_open_items() {
        let past = [
            meeting(
                "meet · Meet - abc-defg-hij",
                "Weekly sync",
                &[],
                &[
                    ("Send the budget", ActionState::Open),
                    ("Book the room", ActionState::Done),
                ],
            ),
            meeting(
                "teams · Call with Ana Ruiz",
                "Contract review",
                &["Ana Ruiz"],
                &[],
            ),
            meeting("zoom · Zoom Meeting", "Revisión de presupuesto", &[], &[]),
            meeting("zoom · Zoom Meeting", "Unrelated demo", &["Luis"], &[]),
        ];

        let series = brief("meet", "Meet - abc-defg-hij", &past);
        assert_eq!(series.earlier.len(), 1);
        assert_eq!(
            series.earlier[0].summary.as_deref(),
            Some("Summary of Weekly sync")
        );
        assert_eq!(series.pending.len(), 1, "done items are left out");
        assert_eq!(series.pending[0].statement, "Send the budget");

        let people = brief("teams", "Llamada con Ana Ruiz", &past);
        assert_eq!(people.earlier[0].title.as_deref(), Some("Contract review"));

        let title = brief("zoom", "Revision de presupuesto", &past);
        assert_eq!(
            title.earlier[0].title.as_deref(),
            Some("Revisión de presupuesto")
        );
        assert_eq!(
            note_query("Revision de presupuesto", &title).as_deref(),
            Some("revision presupuesto")
        );

        // A generic window title says nothing: no brief, rather than every Zoom call.
        assert!(brief("zoom", "Zoom Meeting", &past).is_empty());
    }
}
