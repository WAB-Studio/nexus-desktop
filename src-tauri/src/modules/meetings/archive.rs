//! RF-33: the processed meetings on disk, read-only: for the local MCP and for reusing #tags.

use std::fs;
use std::path::Path;

use serde::Serialize;
use uuid::Uuid;

use super::detect::MeetingApp;
use super::manifest;
use super::summary::{self, Summary};
use super::transcript;

#[derive(Debug, Serialize)]
pub struct Meeting {
    pub id: Uuid,
    pub app: MeetingApp,
    pub started_at_ms: u64,
    pub ended_at_ms: Option<u64>,
    pub server: Option<String>,
    #[serde(flatten)]
    pub summary: Summary,
}

#[derive(Debug, Serialize)]
pub struct Hit {
    pub id: Uuid,
    pub title: String,
    pub lines: Vec<String>,
}

const MAX_LINES_PER_HIT: usize = 20;

/// Newest first.
pub fn list(root: &Path) -> Vec<Meeting> {
    let mut meetings: Vec<Meeting> = manifest::all(root)
        .into_iter()
        .filter_map(|(dir, m)| {
            Some(Meeting {
                summary: summary::read(&dir)?,
                id: m.id,
                app: m.app,
                started_at_ms: m.started_at_ms,
                ended_at_ms: m.ended_at_ms,
                server: m.server,
            })
        })
        .collect();
    meetings.sort_by_key(|m| std::cmp::Reverse(m.started_at_ms));
    meetings
}

/// Every tag used so far, so new meetings reuse them.
pub fn tags(root: &Path) -> Vec<String> {
    let mut tags: Vec<String> = list(root)
        .into_iter()
        .flat_map(|m| m.summary.tags)
        .collect();
    tags.sort();
    tags.dedup();
    tags
}

/// The id is parsed as a `Uuid` by the caller, so it can't point outside `root`.
pub fn transcript(root: &Path, id: Uuid) -> Option<String> {
    fs::read_to_string(root.join(id.to_string()).join(transcript::FILE)).ok()
}

/// Transcript lines that contain `query`, ignoring case, per meeting.
pub fn search(root: &Path, query: &str) -> Vec<Hit> {
    let query = query.to_lowercase();
    list(root)
        .into_iter()
        .filter_map(|m| {
            let text = transcript(root, m.id)?;
            let lines: Vec<String> = text
                .lines()
                .filter(|l| l.to_lowercase().contains(&query))
                .take(MAX_LINES_PER_HIT)
                .map(String::from)
                .collect();
            let titled = m.summary.title.to_lowercase().contains(&query);
            (titled || !lines.is_empty()).then_some(Hit {
                id: m.id,
                title: m.summary.title,
                lines,
            })
        })
        .collect()
}
