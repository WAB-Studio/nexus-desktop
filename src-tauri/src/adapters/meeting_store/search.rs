//! Search over MT's FTS5 tables (`*_fts`), one query per kind of text, grouped by meeting.

use rusqlite::{Connection, params};

use super::{ms, uuid};
use crate::modules::meetings::search::{Found, Hit, MARK_END, MARK_START, Match};

/// Hits shown per meeting and kind, and meetings at most.
const PER_KIND: usize = 3;
const MEETINGS: usize = 50;

/// Per kind: its FTS table, how a row reaches its meeting (`x.meeting_id`) and the moment it was said.
/// Constants only: the typed text goes in as a parameter.
const SOURCES: &[(Found, &str, &str, &str)] = &[
    (
        Found::Title,
        "meetings_fts",
        "meetings x ON x.rowid = f.rowid",
        "NULL",
    ),
    (
        Found::Summary,
        "summaries_fts",
        "summaries x ON x.rowid = f.rowid",
        "NULL",
    ),
    (
        Found::Decision,
        "decisions_fts",
        "decisions x ON x.rowid = f.rowid",
        "x.start_ms",
    ),
    (
        Found::Action,
        "action_items_fts",
        "action_items x ON x.rowid = f.rowid",
        "x.start_ms",
    ),
    (
        Found::Question,
        "open_questions_fts",
        "open_questions x ON x.rowid = f.rowid",
        "x.start_ms",
    ),
    (
        Found::Transcript,
        "utterances_fts",
        "utterances x ON x.rowid = f.rowid",
        "x.start_ms",
    ),
    (
        Found::Label,
        "labels_fts",
        "labels l ON l.rowid = f.rowid JOIN meeting_labels x ON x.label_id = l.id",
        "NULL",
    ),
    (
        Found::Person,
        "people_fts",
        "people p ON p.rowid = f.rowid JOIN speaker_assignments x ON x.person_id = p.id",
        "NULL",
    ),
];

pub fn search(conn: &Connection, query: &str) -> rusqlite::Result<Vec<Match>> {
    let mut found: Vec<Match> = Vec::new();
    for (kind, table, join, at) in SOURCES {
        // `meetings` itself has no `meeting_id`: its own id stands in.
        let meeting = if *kind == Found::Title {
            "x.id"
        } else {
            "x.meeting_id"
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT m.id, m.title, m.started_at, snippet({table}, -1, ?2, ?3, '…', 12), {at}
             FROM {table} f JOIN {join} JOIN meetings m ON upper(m.id) = upper({meeting})
             WHERE {table} MATCH ?1 AND m.lifecycle_state = 'active'
             ORDER BY m.started_at DESC, {at}"
        ))?;
        let rows = stmt.query_map(
            params![query, MARK_START.to_string(), MARK_END.to_string()],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<i64>>(4)?,
                ))
            },
        )?;
        for row in rows {
            let (id, title, started, text, at_ms) = row?;
            let id = uuid(&id);
            let index = match found.iter().position(|m| m.id == id) {
                Some(index) => index,
                None => {
                    found.push(Match {
                        id,
                        title,
                        started_at_ms: ms(&started),
                        hits: Vec::new(),
                    });
                    found.len() - 1
                }
            };
            let hits = &mut found[index].hits;
            if hits.iter().filter(|h| h.found == *kind).count() < PER_KIND {
                hits.push(Hit {
                    found: *kind,
                    text,
                    at_ms: at_ms.map(|at| at.max(0) as u64),
                });
            }
        }
    }
    found.sort_by(|a, b| b.started_at_ms.cmp(&a.started_at_ms));
    found.truncate(MEETINGS);
    Ok(found)
}
