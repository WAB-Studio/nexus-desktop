//! RF-32, RF-33: the meeting's note for Nodex, with the same shape as the app this replaces: date,
//! duration, #tags and where the transcript is, then the summary, the decisions and the tasks.
//! The transcript itself never leaves the PC. The command's id is the meeting's, so a retry or a
//! restart never writes the note twice.

use std::path::Path;

use chrono::{DateTime, Local};
use serde_json::json;

use super::manifest::Manifest;
use super::summary::Summary;
use super::transcript;
use crate::core::command::Command;
use crate::i18n::text_in;
use crate::modules::nodex;

/// Nodex refuses these in a title, as Windows does in a file name.
const FORBIDDEN: &[char] = &[
    '/', '\\', ':', '*', '?', '"', '<', '>', '|', '#', '^', '[', ']',
];
const LONGEST_TITLE: usize = 120;

pub fn command(manifest: &Manifest, dir: &Path, summary: &Summary) -> Command {
    let spanish = summary.language == "es";
    let word = |key: &str| text_in(spanish, &format!("meetings.note.{key}"));
    let start = DateTime::from_timestamp_millis(manifest.started_at_ms as i64)
        .unwrap_or_default()
        .with_timezone(&Local);
    let minutes = manifest
        .ended_at_ms
        .map(|end| end.saturating_sub(manifest.started_at_ms).div_ceil(60_000));
    let server = manifest.server.as_deref().filter(|s| !s.is_empty());
    let tags = tags(summary, server);
    let app = serde_json::to_value(manifest.app).expect("apps serialize as strings");
    let app = text_in(
        spanish,
        &format!("meetings.apps.{}", app.as_str().unwrap_or_default()),
    );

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
    body += &format!("- meeting_id: {}\n", manifest.id);
    let path = dir.join(transcript::FILE);
    body += &format!("- {}: `{}`\n", word("transcript"), path.display());
    body += &format!("\n{}\n", summary.summary.trim());
    section(
        &mut body,
        &word("decisions"),
        summary.decisions.iter().map(|d| {
            let review = if d.review {
                format!(" ({})", word("review"))
            } else {
                String::new()
            };
            format!("{} — {}{review}", d.what, d.who)
        }),
    );
    section(
        &mut body,
        &word("tasks"),
        summary.tasks.iter().map(|t| match t.when.trim() {
            "" => format!("{}: {}", t.who, t.what),
            when => format!("{}: {} ({when})", t.who, t.what),
        }),
    );

    let name = if summary.title.trim().is_empty() {
        app
    } else {
        summary.title.clone()
    };
    let mut command = Command::new(
        nodex::ID,
        "note",
        json!({
            "title": clean(&format!("{} {name}", start.format("%Y-%m-%d"))),
            "folder": folder(&tags),
            "body": body.trim_end(),
        }),
    );
    command.id = manifest.id;
    command
}

/// Claude's project tags, plus the Discord server under `discord/`.
fn tags(summary: &Summary, server: Option<&str>) -> Vec<String> {
    let mut tags: Vec<String> = summary.tags.iter().map(|t| tag(t)).collect();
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
