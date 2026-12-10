//! Full-text search over every meeting, as Meeting Transcriber's: titles, summaries, decisions,
//! actions, open questions, transcripts, labels and people, each hit with where it was found and,
//! when it was said, the moment to open the meeting at.

use serde::Serialize;
use uuid::Uuid;

/// Wraps the matched words in a hit's text (FTS5 `snippet` marks); the view highlights what is between.
pub const MARK_START: char = '\u{2}';
pub const MARK_END: char = '\u{3}';

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Found {
    Title,
    Summary,
    Decision,
    Action,
    Question,
    Transcript,
    Label,
    Person,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hit {
    pub found: Found,
    /// A few words around the match, the matched ones between `MARK_START` and `MARK_END`.
    pub text: String,
    /// Where in the meeting it was said.
    pub at_ms: Option<u64>,
}

/// One meeting that matched, newest first.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Match {
    pub id: Uuid,
    pub title: Option<String>,
    pub started_at_ms: u64,
    /// Archived: the list hides it, so the hit says so (R4-04).
    pub archived: bool,
    pub hits: Vec<Hit>,
}

/// The FTS5 query: every word must appear, each as a prefix (as typed so far), quoted so its syntax
/// can't break the match. `None` when nothing is searchable.
pub fn fts_query(typed: &str) -> Option<String> {
    let words: Vec<String> = typed
        .split_whitespace()
        .map(|w| w.trim_start_matches('#'))
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{}\"*", w.replace('"', "\"\"")))
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}
