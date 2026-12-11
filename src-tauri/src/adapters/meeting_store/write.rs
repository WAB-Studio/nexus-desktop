//! What processing writes: the meeting when it starts and ends, its transcription, each extraction and
//! the Nodex note's state.

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use uuid::Uuid;

use super::{iso, key, labels, new_key, now, runs};
use crate::modules::meetings::artifacts::hex;
use crate::modules::meetings::model::{
    Evidence, Extraction, ExtractionRun, NewMeeting, Transcription,
};

/// Every Nexus recording has both channels, sent to Deepgram one by one.
const SOURCE_PROFILE: &str = "multichannel";
const PROVIDER_DEEPGRAM: &str = "deepgram";
pub(super) const PROVIDER_CLAUDE: &str = "claude";
/// MT's extraction shape.
pub(super) const SCHEMA_VERSION: &str = "1";

/// `test`: recorded in a test run, so it is deleted when the run ends (RNF-07).
pub fn begin(conn: &Connection, m: &NewMeeting, test: bool) -> rusqlite::Result<()> {
    let now = now();
    conn.execute(
        "INSERT OR IGNORE INTO meetings
            (id, context, created_at, language, lifecycle_state, source_profile, started_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?6, ?3)",
        params![key(m.id), m.context, now, m.language, SOURCE_PROFILE, iso(m.started_at_ms)],
    )?;
    if test {
        conn.execute(
            "INSERT OR IGNORE INTO test_meetings (id) VALUES (?1)",
            params![key(m.id)],
        )?;
    }
    Ok(())
}

pub fn end(conn: &Connection, id: Uuid, duration_ms: u64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE meetings SET duration_ms = ?2, updated_at = ?3 WHERE id = ?1",
        params![key(id), duration_ms as i64, now()],
    )?;
    Ok(())
}

/// The items that cite a turn (`utterance_ordinal`, a foreign key to `utterances`).
const CITING: [&str; 3] = ["decisions", "action_items", "open_questions"];

/// A new run's turns replace the earlier ones ("Transcribe again"); the summaries stay until the meeting is
/// summarised again (the view hides their citations meanwhile).
pub fn transcription(conn: &mut Connection, id: Uuid, t: &Transcription) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let (meeting, now) = (key(id), now());
    // Checked at commit, if SQLite checks them at all: the old turns go before the new ones come.
    tx.execute_batch("PRAGMA defer_foreign_keys = ON")?;
    tx.execute(
        "DELETE FROM utterances WHERE upper(meeting_id) = upper(?1)",
        params![meeting],
    )?;
    let mut response = None;
    for a in &t.artifacts {
        tx.execute(
            "INSERT INTO artifacts (id, meeting_id, kind, origin, relative_path, byte_size, sha256, confirmed_at)
             VALUES (?1, ?2, ?3, 'source', ?4, ?5, ?6, ?7)
             ON CONFLICT (meeting_id, relative_path) DO UPDATE
             SET byte_size = excluded.byte_size, sha256 = excluded.sha256, confirmed_at = excluded.confirmed_at",
            params![new_key(), meeting, a.kind, a.relative_path, a.byte_size as i64, a.sha256, now],
        )?;
        if a.kind == "deepgram_response" && response.is_none() {
            response = tx
                .query_row(
                    "SELECT id FROM artifacts WHERE meeting_id = ?1 AND relative_path = ?2",
                    params![meeting, a.relative_path],
                    |row| row.get::<_, String>(0),
                )
                .optional()?;
        }
    }
    let config = hex(format!("{}|{}|{}", t.model, t.language, SOURCE_PROFILE).as_bytes());
    tx.execute(
        "INSERT INTO transcription_runs (id, approved_at, audio_sha256, billable_config_hash, created_at,
            finished_at, job_id, language, meeting_id, model, provider, response_artifact_id, source_profile)
         VALUES (?1, ?2, ?3, ?4, ?2, ?2, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            new_key(),
            now,
            t.audio_sha256,
            config,
            new_key(),
            t.language,
            meeting,
            t.model,
            PROVIDER_DEEPGRAM,
            response,
            SOURCE_PROFILE
        ],
    )?;
    for turn in &t.turns {
        tx.execute(
            "INSERT INTO utterances (id, channel, confidence, end_ms, meeting_id, ordinal, speaker_label, start_ms, text)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                new_key(),
                turn.channel,
                turn.confidence,
                turn.end_ms as i64,
                meeting,
                turn.ordinal,
                turn.speaker_label,
                turn.start_ms as i64,
                turn.text
            ],
        )?;
    }
    // A stale item keeps citing a turn that exists (the last one, where its number is gone), or goes when no
    // turn is left: the foreign keys hold whether they are checked or not.
    for table in CITING {
        tx.execute(
            &format!(
                "DELETE FROM {table} WHERE upper(meeting_id) = upper(?1)
                 AND NOT EXISTS (SELECT 1 FROM utterances u WHERE u.meeting_id = {table}.meeting_id)"
            ),
            params![meeting],
        )?;
        tx.execute(
            &format!(
                "UPDATE {table} SET utterance_ordinal =
                    (SELECT max(u.ordinal) FROM utterances u WHERE u.meeting_id = {table}.meeting_id)
                 WHERE upper(meeting_id) = upper(?1) AND NOT EXISTS (SELECT 1 FROM utterances u
                    WHERE u.meeting_id = {table}.meeting_id AND u.ordinal = {table}.utterance_ordinal)"
            ),
            params![meeting],
        )?;
    }
    tx.commit()
}

pub fn extraction(
    conn: &mut Connection,
    id: Uuid,
    run: &ExtractionRun,
    e: &Extraction,
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let (meeting, now, run_id) = (key(id), now(), new_key());
    // The newest run is the one shown: the earlier ones stay, unchosen.
    tx.execute(
        "UPDATE extraction_runs SET chosen_at = NULL WHERE meeting_id = ?1",
        params![meeting],
    )?;
    tx.execute(
        "INSERT INTO extraction_runs (id, accepted_at, chosen_at, created_at, input_hash, job_id, meeting_id,
            model, prompt_version, provider, schema_version, last_error)
         VALUES (?1, ?2, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            run_id,
            now,
            run.input_hash,
            new_key(),
            meeting,
            run.model,
            run.prompt_version,
            PROVIDER_CLAUDE,
            SCHEMA_VERSION,
            runs::mended_text(&run.mended)
        ],
    )?;
    tx.execute(
        "INSERT INTO summaries (id, meeting_id, extraction_run_id, abstract, body, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![new_key(), meeting, run_id, e.abstract_text, e.summary, now],
    )?;
    let source = source_sha(&tx, &meeting)?;
    let item = Item {
        tx: &tx,
        meeting: &meeting,
        run: &run_id,
        source: &source,
        now: &now,
    };
    for (ordinal, d) in e.decisions.iter().enumerate() {
        item.insert(
            "decisions",
            "statement",
            ordinal,
            &d.statement,
            None,
            &d.evidence,
        )?;
    }
    for (ordinal, a) in e.actions.iter().enumerate() {
        let due = a.due_date.as_deref();
        item.insert(
            "action_items",
            "statement",
            ordinal,
            &a.statement,
            Some(due),
            &a.evidence,
        )?;
    }
    for (ordinal, q) in e.open_questions.iter().enumerate() {
        item.insert(
            "open_questions",
            "question",
            ordinal,
            &q.question,
            None,
            &q.evidence,
        )?;
    }
    if let Some(title) = e.title.as_deref().filter(|t| !t.trim().is_empty()) {
        tx.execute(
            "UPDATE meetings SET title = COALESCE(title, ?2), updated_at = ?3 WHERE id = ?1",
            params![meeting, title.trim(), now],
        )?;
    }
    for path in e.labels.iter().filter(|p| labels::named(p)) {
        let label = labels::ensure(&tx, path)?;
        tx.execute(
            "INSERT OR IGNORE INTO meeting_labels (meeting_id, label_id, created_at) VALUES (?1, ?2, ?3)",
            params![meeting, label, now],
        )?;
    }
    tx.commit()
}

/// One cited item of a run: decisions, action_items and open_questions share these columns.
struct Item<'a> {
    tx: &'a Transaction<'a>,
    meeting: &'a str,
    run: &'a str,
    source: &'a str,
    now: &'a str,
}

impl Item<'_> {
    /// `due`: `Some` only for action items (whose `due_date` may be null).
    fn insert(
        &self,
        table: &str,
        text_column: &str,
        ordinal: usize,
        text: &str,
        due: Option<Option<&str>>,
        ev: &Evidence,
    ) -> rusqlite::Result<()> {
        let (due_column, due_value) = match due {
            Some(due) => (", due_date", due),
            None => ("", None),
        };
        let due_param = if due.is_some() { ", ?12" } else { "" };
        let sql = format!(
            "INSERT INTO {table} (id, created_at, end_ms, extraction_run_id, meeting_id, ordinal, quoted_text,
                source_artifact_sha256, speaker_label, start_ms, {text_column}, utterance_ordinal{due_column})
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?13{due_param})"
        );
        self.tx.execute(
            &sql,
            params![
                new_key(),
                self.now,
                ev.end_ms as i64,
                self.run,
                self.meeting,
                ordinal as i64,
                ev.quoted_text,
                self.source,
                ev.speaker_label,
                ev.start_ms as i64,
                text,
                due_value,
                ev.utterance_ordinal
            ],
        )?;
        Ok(())
    }
}

/// The items cite the transcript made from this audio: MT's `source_artifact_sha256`.
fn source_sha(tx: &Transaction, meeting: &str) -> rusqlite::Result<String> {
    let sha = tx
        .query_row(
            "SELECT audio_sha256 FROM transcription_runs WHERE meeting_id = ?1 ORDER BY created_at DESC LIMIT 1",
            params![meeting],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    Ok(sha.unwrap_or_else(|| "0".repeat(64)))
}

/// `note_id`: the id Nodex answered with when it wrote the note; an edit keeps the one it had.
pub fn note(
    conn: &Connection,
    id: Uuid,
    title: &str,
    note_id: Option<&str>,
    error: Option<&str>,
) -> rusqlite::Result<()> {
    let now = now();
    let synced = error.is_none().then_some(now.as_str());
    conn.execute(
        "INSERT INTO nodex_notes (meeting_id, title, note_id, pending_since, tries, synced_at, last_error)
         VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)
         ON CONFLICT (meeting_id) DO UPDATE SET title = excluded.title, tries = nodex_notes.tries + 1,
            note_id = COALESCE(excluded.note_id, nodex_notes.note_id), next_try_at = NULL,
            synced_at = COALESCE(excluded.synced_at, nodex_notes.synced_at), last_error = excluded.last_error",
        params![key(id), title, note_id, now, synced, error],
    )?;
    Ok(())
}
