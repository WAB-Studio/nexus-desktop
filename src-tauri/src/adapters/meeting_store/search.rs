//! Search over MT's FTS5 tables (`*_fts`), one query per kind of text, grouped by meeting.

use rusqlite::{Connection, params};

use super::{ms, uuid};
use crate::modules::meetings::search::{Found, Hit, MARK_END, MARK_START, Match};

/// Hits shown per meeting and kind, and meetings at most.
const PER_KIND: usize = 3;
const MEETINGS: usize = 50;

/// Per kind: its FTS table, how a row reaches its meeting (`x.meeting_id`), the moment it was said, and whether it
/// belongs to a summary (`x.extraction_run_id`). Constants only: the typed text goes in as a parameter.
const SOURCES: &[(Found, &str, &str, &str, bool)] = &[
    (
        Found::Title,
        "meetings_fts",
        "meetings x ON x.rowid = f.rowid",
        "NULL",
        false,
    ),
    (
        Found::Summary,
        "summaries_fts",
        "summaries x ON x.rowid = f.rowid",
        "NULL",
        true,
    ),
    (
        Found::Decision,
        "decisions_fts",
        "decisions x ON x.rowid = f.rowid",
        "x.start_ms",
        true,
    ),
    (
        Found::Action,
        "action_items_fts",
        "action_items x ON x.rowid = f.rowid",
        "x.start_ms",
        true,
    ),
    (
        Found::Question,
        "open_questions_fts",
        "open_questions x ON x.rowid = f.rowid",
        "x.start_ms",
        true,
    ),
    (
        Found::Transcript,
        "utterances_fts",
        "utterances x ON x.rowid = f.rowid",
        "x.start_ms",
        false,
    ),
    (
        Found::Label,
        "labels_fts",
        "labels l ON l.rowid = f.rowid JOIN meeting_labels x ON x.label_id = l.id",
        "NULL",
        false,
    ),
    // A meeting type is a #tag too, so `#Standup` finds the meetings of that type.
    (
        Found::Label,
        "meeting_types_fts",
        "meeting_types t ON t.rowid = f.rowid JOIN meeting_type_links x ON upper(x.meeting_type_id) = upper(t.id)",
        "NULL",
        false,
    ),
    (
        Found::Person,
        "people_fts",
        "people p ON p.rowid = f.rowid JOIN speaker_assignments x ON x.person_id = p.id",
        "NULL",
        false,
    ),
];

/// R4-04: only the summary shown counts, MT's `TheRunThatCounts` (`runs::SHOWN`); earlier ones are not found.
const SHOWN_RUN: &str = "AND upper(x.extraction_run_id) = upper((SELECT r.id FROM extraction_runs r
    WHERE upper(r.meeting_id) = upper(m.id) AND r.accepted_at IS NOT NULL
    ORDER BY max(r.accepted_at, coalesce(r.chosen_at, r.accepted_at)) DESC, r.accepted_at DESC, r.created_at DESC,
        r.id DESC
    LIMIT 1))";

pub fn search(conn: &Connection, query: &str) -> rusqlite::Result<Vec<Match>> {
    let mut found: Vec<Match> = Vec::new();
    for (kind, table, join, at, summary) in SOURCES {
        let shown = if *summary { SHOWN_RUN } else { "" };
        // `meetings` itself has no `meeting_id`: its own id stands in.
        let meeting = if *kind == Found::Title {
            "x.id"
        } else {
            "x.meeting_id"
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT m.id, m.title, m.started_at, snippet({table}, -1, ?2, ?3, '…', 12), {at},
                m.archived_at IS NOT NULL
             FROM {table} f JOIN {join} JOIN meetings m ON upper(m.id) = upper({meeting})
             WHERE {table} MATCH ?1 AND m.lifecycle_state = 'active' {shown}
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
                    r.get::<_, bool>(5)?,
                ))
            },
        )?;
        for row in rows {
            let (id, title, started, text, at_ms, archived) = row?;
            let id = uuid(&id);
            let index = match found.iter().position(|m| m.id == id) {
                Some(index) => index,
                None => {
                    found.push(Match {
                        id,
                        title,
                        started_at_ms: ms(&started),
                        archived,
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
    found.sort_by_key(|m| std::cmp::Reverse(m.started_at_ms));
    found.truncate(MEETINGS);
    Ok(found)
}
