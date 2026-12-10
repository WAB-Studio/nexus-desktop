//! What the meetings view, the summary prompt and the MCP read.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension, Row, params};
use uuid::Uuid;

use super::{actions, key, labels, ms, runs, types, uuid};
use crate::modules::meetings::model::{
    Action, Decision, Detail, Evidence, Hit, Listed, Question, Removable, Run, Turn,
};

/// Lines a search returns per meeting.
const HIT_LINES: usize = 5;

/// `table` and `column` are constants of this module, never input.
pub fn count(conn: &Connection, table: &str, column: &str, id: Uuid) -> rusqlite::Result<i64> {
    conn.query_row(
        &format!("SELECT COUNT(*) FROM {table} WHERE upper({column}) = ?1"),
        params![key(id)],
        |r| r.get(0),
    )
}

/// A transcription leaves a `manifest` artifact that deleting the transcript keeps: without turns but with
/// it, the transcript went on purpose and nothing is paid for again. A summarised meeting whose note Nodex never
/// answered (its outbox row, under the meeting's id, not sent and no answer kept) is still pending, so a restart
/// sends the note instead of losing it.
pub fn pending(conn: &Connection, id: Uuid) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT (NOT EXISTS (SELECT 1 FROM summaries WHERE upper(meeting_id) = ?1)
            AND (EXISTS (SELECT 1 FROM utterances WHERE upper(meeting_id) = ?1)
                OR NOT EXISTS (SELECT 1 FROM artifacts WHERE upper(meeting_id) = ?1 AND kind = 'manifest')))
            OR (EXISTS (SELECT 1 FROM commands WHERE id = ?2 AND status != 'sent')
                AND NOT EXISTS (SELECT 1 FROM nodex_notes WHERE upper(meeting_id) = ?1
                    AND (synced_at IS NOT NULL OR last_error IS NOT NULL)))",
        params![key(id), id],
        |r| r.get(0),
    )
}

pub fn turns(conn: &Connection, id: Uuid) -> rusqlite::Result<Vec<Turn>> {
    let mut stmt = conn.prepare(
        "SELECT ordinal, channel, speaker_label, start_ms, end_ms, text, confidence
         FROM utterances WHERE upper(meeting_id) = ?1 ORDER BY ordinal",
    )?;
    stmt.query_map(params![key(id)], |r| {
        Ok(Turn {
            ordinal: r.get(0)?,
            channel: r.get(1)?,
            speaker_label: r.get(2)?,
            start_ms: r.get::<_, i64>(3)? as u64,
            end_ms: r.get::<_, i64>(4)? as u64,
            text: r.get(5)?,
            confidence: r.get(6)?,
        })
    })?
    .collect()
}

/// Every active meeting, newest first; `only`: just that one.
pub fn list(conn: &Connection, only: Option<Uuid>) -> rusqlite::Result<Vec<Listed>> {
    let names = labels::paths(conn)?;
    let typed = types::by_meeting(conn)?;
    let mut tagged: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut stmt = conn.prepare("SELECT meeting_id, label_id FROM meeting_labels")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (meeting, label) = row?;
        if let Some(path) = names.get(&label) {
            tagged
                .entry(meeting.to_uppercase())
                .or_default()
                .push(path.clone());
        }
    }
    let mut stmt = conn.prepare(
        "SELECT m.id, m.title, m.context, m.started_at, m.duration_ms, m.language, m.archived_at IS NOT NULL,
            m.audio_removed_at IS NOT NULL,
            (SELECT s.abstract FROM summaries s JOIN extraction_runs r ON r.id = s.extraction_run_id
             WHERE s.meeting_id = m.id AND r.accepted_at IS NOT NULL
             ORDER BY max(r.accepted_at, coalesce(r.chosen_at, r.accepted_at)) DESC, r.accepted_at DESC LIMIT 1)
         FROM meetings m
         WHERE m.lifecycle_state = 'active' AND (?1 IS NULL OR upper(m.id) = ?1)
         ORDER BY m.started_at DESC",
    )?;
    stmt.query_map(params![only.map(key)], |r| {
        let id: String = r.get(0)?;
        Ok(Listed {
            id: uuid(&id),
            title: r.get(1)?,
            context: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
            started_at_ms: ms(&r.get::<_, String>(3)?),
            duration_ms: r.get::<_, Option<i64>>(4)?.map(|d| d.max(0) as u64),
            language: r.get(5)?,
            archived: r.get(6)?,
            audio_removed: r.get(7)?,
            abstract_text: r.get(8)?,
            labels: tagged.get(&id.to_uppercase()).cloned().unwrap_or_default(),
            types: typed.get(&id.to_uppercase()).cloned().unwrap_or_default(),
        })
    })?
    .collect()
}

pub fn detail(conn: &Connection, id: Uuid) -> rusqlite::Result<Option<Detail>> {
    let Some(listed) = list(conn, Some(id))?.pop() else {
        return Ok(None);
    };
    let meeting = key(id);
    let run = runs::shown(conn, &meeting)?;
    let summary = match &run {
        Some(run) => conn
            .query_row(
                "SELECT body FROM summaries WHERE extraction_run_id = ?1",
                params![run],
                |r| r.get::<_, Option<String>>(0),
            )
            .optional()?
            .flatten(),
        None => None,
    };
    let run = run.unwrap_or_default();
    let decisions = items(conn, "decisions", "statement, NULL", &run, |r| {
        Ok(Decision {
            statement: r.get(0)?,
            evidence: evidence(r)?,
        })
    })?;
    let actions = items(conn, "action_items", "statement, due_date", &run, |r| {
        Ok(Action {
            statement: r.get(0)?,
            due_date: r.get(1)?,
            evidence: evidence(r)?,
        })
    })?;
    let open_questions = items(conn, "open_questions", "question, NULL", &run, |r| {
        Ok(Question {
            question: r.get(0)?,
            evidence: evidence(r)?,
        })
    })?;
    let mut stmt = conn.prepare(
        "SELECT a.speaker_label, p.display_name FROM speaker_assignments a
         JOIN people p ON p.id = a.person_id WHERE upper(a.meeting_id) = ?1",
    )?;
    let voices = stmt
        .query_map(params![meeting], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?
        .collect::<Result<_, _>>()?;
    let transcribed = last_run(
        conn,
        "transcription_runs",
        "finished_at",
        "meeting_id",
        &meeting,
    )?;
    // Who wrote the summary shown, as MT says it.
    let summarised = last_run(conn, "extraction_runs", "accepted_at", "id", &run)?;
    let summaries = runs::versions(conn, &meeting)?;
    let refusal = runs::refusal(conn, &meeting)?;
    let mended = runs::mended(conn, &run)?;
    let action_progress = actions::progress(conn, &run)?;
    let removable = removable(conn, &meeting)?;
    Ok(Some(Detail {
        listed,
        summary,
        decisions,
        actions,
        open_questions,
        voices,
        transcribed,
        summarised,
        action_progress,
        summaries,
        refusal,
        mended,
        removable,
    }))
}

/// MT's `MeetingRemoval.WhyNot`: each half goes only while the other one stays.
fn removable(conn: &Connection, meeting: &str) -> rusqlite::Result<Removable> {
    let (audio, transcript): (bool, bool) = conn.query_row(
        "SELECT
            (SELECT audio_removed_at IS NULL FROM meetings WHERE upper(id) = ?1)
                AND EXISTS (SELECT 1 FROM artifacts WHERE upper(meeting_id) = ?1 AND kind = 'audio'),
            EXISTS (SELECT 1 FROM utterances WHERE upper(meeting_id) = ?1)
                OR EXISTS (SELECT 1 FROM artifacts WHERE upper(meeting_id) = ?1
                    AND kind IN ('deepgram_response', 'extraction', 'transcript', 'utterances', 'summary'))",
        params![meeting],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    Ok(Removable {
        audio: audio && transcript,
        transcript: transcript && audio,
    })
}

/// Columns 0 and 1 are `fields`; the evidence follows from 2.
fn items<T>(
    conn: &Connection,
    table: &str,
    fields: &str,
    run: &str,
    make: impl Fn(&Row) -> rusqlite::Result<T>,
) -> rusqlite::Result<Vec<T>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {fields}, utterance_ordinal, start_ms, end_ms, speaker_label, quoted_text
         FROM {table} WHERE extraction_run_id = ?1 ORDER BY ordinal"
    ))?;
    stmt.query_map(params![run], |r| make(r))?.collect()
}

fn evidence(r: &Row) -> rusqlite::Result<Evidence> {
    Ok(Evidence {
        utterance_ordinal: r.get(2)?,
        start_ms: r.get::<_, i64>(3)? as u64,
        end_ms: r.get::<_, i64>(4)? as u64,
        speaker_label: r.get(5)?,
        quoted_text: r.get(6)?,
    })
}

/// The newest finished run of `table` whose `column` is `value` (a meeting's, or one run by its id).
fn last_run(
    conn: &Connection,
    table: &str,
    done: &str,
    column: &str,
    value: &str,
) -> rusqlite::Result<Option<Run>> {
    conn.query_row(
        &format!(
            "SELECT provider, model, {done} FROM {table}
             WHERE upper({column}) = upper(?1) AND {done} IS NOT NULL ORDER BY {done} DESC LIMIT 1"
        ),
        params![value],
        |r| {
            Ok(Run {
                provider: r.get(0)?,
                model: r.get(1)?,
                at_ms: ms(&r.get::<_, String>(2)?),
            })
        },
    )
    .optional()
}

/// Every word of `query` must appear (FTS5, each word quoted so its syntax can't break the match).
pub fn search(conn: &Connection, query: &str) -> rusqlite::Result<Vec<Hit>> {
    let words: Vec<String> = query
        .split_whitespace()
        .map(|w| format!("\"{}\"", w.replace('"', "\"\"")))
        .collect();
    if words.is_empty() {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "SELECT u.meeting_id, m.title, u.text FROM utterances_fts f
         JOIN utterances u ON u.rowid = f.rowid
         JOIN meetings m ON m.id = u.meeting_id
         WHERE utterances_fts MATCH ?1 AND m.lifecycle_state = 'active'
         ORDER BY m.started_at DESC, u.ordinal",
    )?;
    let mut hits: Vec<Hit> = Vec::new();
    for row in stmt.query_map(params![words.join(" ")], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, String>(2)?,
        ))
    })? {
        let (id, title, text) = row?;
        let id = uuid(&id);
        match hits.last_mut() {
            Some(hit) if hit.id == id => {
                if hit.lines.len() < HIT_LINES {
                    hit.lines.push(text);
                }
            }
            _ => hits.push(Hit {
                id,
                title,
                lines: vec![text],
            }),
        }
    }
    Ok(hits)
}
