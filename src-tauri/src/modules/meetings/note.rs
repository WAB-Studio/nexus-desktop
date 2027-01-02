//! RF-32, RF-33: the meeting's note for Nodex, with the same shape as the app this replaces: date,
//! duration, #tags, then the summary, the decisions, the actions and the open questions, read from the
//! meetings store. The transcript itself never leaves the PC. The command's id is the meeting's, so a
//! retry or a restart never writes the note twice.

use chrono::{DateTime, Local};
use serde_json::json;
use uuid::Uuid;

use super::manifest::Manifest;
use super::model::{Detail, with_voice_names};
use crate::core::command::Command;
use crate::i18n::{language, text_in};
use crate::modules::nodex::{self, privacy};
use crate::ports::PortError;

/// Nodex refuses these in a title, as Windows does in a file name.
const FORBIDDEN: &[char] = &[
    '/', '\\', ':', '*', '?', '"', '<', '>', '|', '#', '^', '[', ']',
];
const LONGEST_TITLE: usize = 120;

/// A new meeting's id, which its note carries: one in 360 random ids has a run of digits that passes for a card number,
/// and Nodex would refuse the note (RNF-09).
pub fn new_id() -> Uuid {
    loop {
        let id = Uuid::new_v4();
        if privacy::find_secret(&id.to_string()).is_none() {
            return id;
        }
    }
}

/// In the language the summary was written in, so its voices and headings match it; with none to tell by, the
/// meeting's language, and a meeting in mixed languages (`multi`) in the person's.
pub fn command(manifest: &Manifest, meeting: &Detail) -> Command {
    let listed = &meeting.listed;
    let spanish = meeting
        .summary_in_spanish()
        .unwrap_or_else(|| match listed.language.as_str() {
            "es" => true,
            "en" => false,
            _ => language() == "es",
        });
    let word = |key: &str| text_in(spanish, &format!("meetings.note.{key}"));
    let start = DateTime::from_timestamp_millis(listed.started_at_ms as i64)
        .unwrap_or_default()
        .with_timezone(&Local);
    let minutes = listed.duration_ms.map(|d| d.div_ceil(60_000));
    let server = manifest.server.as_deref().filter(|s| !s.is_empty());
    let tags = tags(&listed.labels, server);
    let app = serde_json::to_value(manifest.app).expect("apps serialize as strings");
    let app = text_in(
        spanish,
        &format!("meetings.apps.{}", app.as_str().unwrap_or_default()),
    );
    // Claude names voices by their labels: the note names them as the app does.
    let named = |said: &str| with_voice_names(said, &meeting.voices, spanish);
    // Who said it, when "Who is who" named the voice.
    let who = |label: &str| {
        meeting
            .voices
            .get(label)
            .map_or(String::new(), |name| format!(" — {name}"))
    };

    let mut body = format!("- {}: {}\n", word("date"), start.format("%Y-%m-%d %H:%M"));
    if let Some(minutes) = minutes {
        body += &format!("- {}: {minutes} min\n", word("duration"));
    }
    body += &format!("- {}: {app}\n", word("app"));
    if let Some(server) = server {
        body += &format!("- {}: {server}\n", word("server"));
    }
    if !tags.is_empty() {
        let tags: Vec<String> = tags.iter().map(|t| format!("#{t}")).collect();
        body += &format!("- {}: {}\n", word("tags"), tags.join(" "));
    }
    body += &format!("- meeting_id: {}\n", listed.id);
    body += &format!(
        "\n{}\n",
        named(meeting.summary.as_deref().unwrap_or_default().trim())
    );
    section(
        &mut body,
        &word("decisions"),
        meeting
            .decisions
            .iter()
            .map(|d| format!("{}{}", named(&d.statement), who(&d.evidence.speaker_label))),
    );
    section(
        &mut body,
        &word("tasks"),
        meeting.actions.iter().map(|a| {
            let said = named(&a.statement);
            match a.due_date.as_deref() {
                Some(due) => format!("{said} ({due}){}", who(&a.evidence.speaker_label)),
                None => format!("{said}{}", who(&a.evidence.speaker_label)),
            }
        }),
    );
    section(
        &mut body,
        &word("questions"),
        meeting.open_questions.iter().map(|q| named(&q.question)),
    );

    let name = listed
        .title
        .clone()
        .filter(|t| !t.trim().is_empty())
        .unwrap_or(app);
    let mut command = Command::new(
        nodex::ID,
        "note",
        json!({
            "title": clean(&format!("{} {name}", start.format("%Y-%m-%d"))),
            "folder": folder(&tags),
            "body": body.trim_end(),
        }),
    );
    command.id = listed.id;
    command
}

/// R4-10: Nodex keeps one note per title, so a meeting whose title another meeting's note already has (a daily
/// standup, a recurring review) gets its start time after it, then a number: two meetings never share a note.
pub fn unique(
    command: &mut Command,
    started_at_ms: u64,
    taken: impl Fn(&str) -> Result<bool, PortError>,
) -> Result<(), PortError> {
    let title = command.payload["title"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    if !taken(title.as_str())? {
        return Ok(());
    }
    // `:` is refused in a Nodex title.
    let start = DateTime::from_timestamp_millis(started_at_ms as i64)
        .unwrap_or_default()
        .with_timezone(&Local);
    let timed = clean(&format!("{title} · {}", start.format("%Hh%M")));
    let mut candidate = timed.clone();
    let mut n = 2;
    while taken(candidate.as_str())? {
        candidate = clean(&format!("{timed} ({n})"));
        n += 1;
    }
    command.payload["title"] = candidate.into();
    Ok(())
}

/// The meeting's project labels, plus the Discord server under `discord/`.
fn tags(labels: &[String], server: Option<&str>) -> Vec<String> {
    let mut tags: Vec<String> = labels.iter().map(|t| tag(t)).collect();
    if let Some(server) = server {
        tags.push(tag(&format!("discord/{server}")));
    }
    tags.retain(|t| !t.is_empty());
    tags.dedup();
    tags
}

/// `Project X/Sub` → `project-x/sub`: at most three levels, each lowercase letters, digits, `-` and `_`.
fn tag(path: &str) -> String {
    let level = |name: &str| {
        let mut tag = String::new();
        for c in name.trim().to_lowercase().chars() {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                tag.push(c);
            } else if c.is_whitespace() && !tag.is_empty() && !tag.ends_with('-') {
                tag.push('-');
            }
        }
        tag.trim_end_matches('-').to_string()
    };
    let levels: Vec<String> = path
        .split('/')
        .map(level)
        .filter(|l| !l.is_empty())
        .collect();
    levels[..levels.len().min(3)].join("/")
}

/// The deepest tag's path (the first one on a tie, so a project before the Discord server), as
/// Nodex folders also go three deep; the root when there is none.
fn folder(tags: &[String]) -> String {
    tags.iter()
        .rev()
        .max_by_key(|t| t.split('/').count())
        .map(|t| t.split('/').map(clean).collect::<Vec<_>>().join("/"))
        .unwrap_or_default()
}

fn clean(text: &str) -> String {
    let spaced: String = text
        .chars()
        .map(|c| {
            if FORBIDDEN.contains(&c) || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let kept = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    kept.trim_start_matches('.')
        .trim_start()
        .chars()
        .take(LONGEST_TITLE)
        .collect()
}

fn section(body: &mut String, heading: &str, items: impl Iterator<Item = String>) {
    let items: Vec<String> = items.collect();
    if items.is_empty() {
        return;
    }
    *body += &format!("\n## {heading}\n\n");
    for item in items {
        *body += &format!("- {item}\n");
    }
}
