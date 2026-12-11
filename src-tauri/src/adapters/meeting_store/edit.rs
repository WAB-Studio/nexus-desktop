//! What the person changes on a meeting, with MT's rules for deleting half of it. Foreign keys are off
//! in Nexus's connection, so every delete names the rows it takes.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use uuid::Uuid;

use super::{key, new_key, now};
use crate::modules::meetings::model::Artifact;
use crate::ports::PortError;

/// The rows a transcript is made of, children before parents.
const TRANSCRIPT_TABLES: &[&str] = &[
    "decisions",
    "action_items",
    "open_questions",
    "summaries",
    "extraction_runs",
    "utterances",
    "transcription_runs",
];
/// Every table that hangs off a meeting.
const MEETING_TABLES: &[&str] = &[
    "decisions",
    "action_items",
    "open_questions",
    "summaries",
    "extraction_runs",
    "utterances",
    "transcription_runs",
    "speaker_assignments",
    "meeting_labels",
    "meeting_type_links",
    "terminology_corrections",
    "nodex_notes",
    "capture_source_changes",
    "nexus_note_bodies",
    "nexus_note_states",
    "artifacts",
];
/// Artifact kinds that go with the transcript (MT's "delete transcript").
const TRANSCRIPT_KINDS: &str =
    "('deepgram_response', 'extraction', 'transcript', 'utterances', 'summary')";
const AUDIO_KINDS: &str = "('audio', 'spool_block')";

pub fn rename(conn: &Connection, id: Uuid, title: &str) -> rusqlite::Result<()> {
    let title = Some(title.trim()).filter(|t| !t.is_empty());
    conn.execute(
        "UPDATE meetings SET title = ?2, updated_at = ?3 WHERE upper(id) = ?1",
        params![key(id), title, now()],
    )?;
    Ok(())
}

/// MT's archive: the meeting leaves the list and comes back with `archived` false.
pub fn archive(conn: &Connection, id: Uuid, archived: bool) -> rusqlite::Result<()> {
    let now = now();
    conn.execute(
        "UPDATE meetings SET archived_at = ?2, updated_at = ?3 WHERE upper(id) = ?1 AND lifecycle_state = 'active'",
        params![key(id), archived.then_some(now.as_str()), now],
    )?;
    Ok(())
}

pub fn voices(
    conn: &mut Connection,
    id: Uuid,
    voices: &BTreeMap<String, String>,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let (meeting, now) = (key(id), now());
    tx.execute(
        "DELETE FROM speaker_assignments WHERE upper(meeting_id) = ?1",
        params![meeting],
    )?;
    for (label, name) in voices.iter().filter(|(_, n)| !n.trim().is_empty()) {
        let person = person(&tx, name.trim(), &now)?;
        tx.execute(
            "INSERT INTO speaker_assignments (meeting_id, speaker_label, person_id, assigned_by, assigned_at)
             VALUES (?1, ?2, ?3, 'person', ?4)",
            params![meeting, label, person, now],
        )?;
    }
    tx.commit()
}

/// The person called `name`, made if nobody is.
pub(super) fn person(tx: &Transaction, name: &str, now: &str) -> rusqlite::Result<String> {
    let found = tx
        .query_row(
            "SELECT id FROM people WHERE display_name = ?1 COLLATE NOCASE",
            params![name],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    if let Some(id) = found {
        return Ok(id);
    }
    let id = new_key();
    tx.execute(
        "INSERT INTO people (id, created_at, display_name, is_me, updated_at) VALUES (?1, ?2, ?3, 0, ?2)",
        params![id, now, name],
    )?;
    Ok(id)
}

/// Refused when the transcript is already gone: a meeting keeps one of the two (MT's rule).
pub fn remove_audio(conn: &mut Connection, id: Uuid) -> Result<Vec<Artifact>, PortError> {
    let tx = conn.transaction()?;
    let meeting = key(id);
    if count(&tx, "utterances", &meeting)? == 0 {
        return Err(PortError::Failed("the transcript is already gone".into()));
    }
    let gone = artifacts(&tx, &meeting, AUDIO_KINDS)?;
    tx.execute(
        "UPDATE meetings SET audio_removed_at = ?2, updated_at = ?2 WHERE upper(id) = ?1",
        params![meeting, now()],
    )?;
    tx.commit()?;
    Ok(gone)
}

/// The transcript, its runs and everything summarised from it. Refused when the audio is already gone.
pub fn remove_transcript(conn: &mut Connection, id: Uuid) -> Result<Vec<Artifact>, PortError> {
    let tx = conn.transaction()?;
    let meeting = key(id);
    let audio_gone: bool = tx.query_row(
        "SELECT audio_removed_at IS NOT NULL FROM meetings WHERE upper(id) = ?1",
        params![meeting],
        |r| r.get(0),
    )?;
    if audio_gone {
        return Err(PortError::Failed("the audio is already gone".into()));
    }
    tx.execute(
        "DELETE FROM action_item_progress WHERE extraction_run_id IN
            (SELECT id FROM extraction_runs WHERE upper(meeting_id) = ?1)",
        params![meeting],
    )?;
    for table in TRANSCRIPT_TABLES {
        clear(&tx, table, &meeting)?;
    }
    let gone = artifacts(&tx, &meeting, TRANSCRIPT_KINDS)?;
    tx.execute(
        "UPDATE meetings SET updated_at = ?2 WHERE upper(id) = ?1",
        params![meeting, now()],
    )?;
    tx.commit()?;
    Ok(gone)
}

pub fn delete(conn: &mut Connection, id: Uuid) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    delete_rows(&tx, id)?;
    tx.commit()
}

/// Every row of the meeting, inside the caller's transaction.
pub fn delete_rows(tx: &Transaction, id: Uuid) -> rusqlite::Result<()> {
    let meeting = key(id);
    tx.execute(
        "DELETE FROM action_item_progress WHERE extraction_run_id IN
            (SELECT id FROM extraction_runs WHERE upper(meeting_id) = ?1)",
        params![meeting],
    )?;
    for table in MEETING_TABLES {
        clear(tx, table, &meeting)?;
    }
    tx.execute(
        "DELETE FROM meetings WHERE upper(id) = ?1",
        params![meeting],
    )?;
    Ok(())
}

/// `table` is one of this module's constants.
fn clear(tx: &Transaction, table: &str, meeting: &str) -> rusqlite::Result<()> {
    tx.execute(
        &format!("DELETE FROM {table} WHERE upper(meeting_id) = ?1"),
        params![meeting],
    )?;
    Ok(())
}

fn count(tx: &Transaction, table: &str, meeting: &str) -> rusqlite::Result<i64> {
    tx.query_row(
        &format!("SELECT COUNT(*) FROM {table} WHERE upper(meeting_id) = ?1"),
        params![meeting],
        |r| r.get(0),
    )
}

/// Takes the meeting's artifacts of `kinds` out of the table and returns them, for their files to go too.
fn artifacts(tx: &Transaction, meeting: &str, kinds: &str) -> rusqlite::Result<Vec<Artifact>> {
    let filter = format!("upper(meeting_id) = ?1 AND kind IN {kinds}");
    let mut stmt = tx.prepare(&format!(
        "SELECT kind, relative_path, byte_size, sha256 FROM artifacts WHERE {filter}"
    ))?;
    let gone = stmt
        .query_map(params![meeting], |r| {
            Ok(Artifact {
                kind: r.get(0)?,
                relative_path: r.get(1)?,
                byte_size: r.get::<_, i64>(2)?.max(0) as u64,
                sha256: r.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    tx.execute(
        &format!("DELETE FROM artifacts WHERE {filter}"),
        params![meeting],
    )?;
    Ok(gone)
}
