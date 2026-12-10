//! A meeting's summaries: every accepted extraction run, which one is shown, and choosing another, with
//! Meeting Transcriber's rule for the one that counts.

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::write::{PROVIDER_CLAUDE, SCHEMA_VERSION};
use super::{key, ms, new_key, now, uuid};
use crate::modules::meetings::model::{ExtractionRun, Mend, Refusal, SummaryVersion};
use crate::ports::PortError;

/// MT's `TheRunThatCounts`: the accepted run chosen or accepted last.
const SHOWN: &str = "SELECT id FROM extraction_runs
    WHERE upper(meeting_id) = ?1 AND accepted_at IS NOT NULL
    ORDER BY max(accepted_at, coalesce(chosen_at, accepted_at)) DESC, accepted_at DESC, created_at DESC, id DESC
    LIMIT 1";

pub fn shown(conn: &Connection, meeting: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(SHOWN, params![meeting], |r| r.get(0))
        .optional()
}

/// Newest first, so the first is the latest.
pub fn versions(conn: &Connection, meeting: &str) -> rusqlite::Result<Vec<SummaryVersion>> {
    let shown = shown(conn, meeting)?;
    let mut stmt = conn.prepare(
        "SELECT id, coalesce(model, provider), accepted_at FROM extraction_runs
         WHERE upper(meeting_id) = ?1 AND accepted_at IS NOT NULL
         ORDER BY accepted_at DESC, created_at DESC, id DESC",
    )?;
    stmt.query_map(params![meeting], |r| {
        let id: String = r.get(0)?;
        Ok(SummaryVersion {
            run: uuid(&id),
            written_by: r.get(1)?,
            accepted_at_ms: ms(&r.get::<_, String>(2)?),
            shown: shown.as_deref() == Some(id.as_str()),
        })
    })?
    .collect()
}

/// Refused for a run that isn't one of the meeting's accepted summaries.
pub fn show(conn: &Connection, id: Uuid, run: Uuid) -> Result<(), PortError> {
    let changed = conn.execute(
        "UPDATE extraction_runs SET chosen_at = ?3
         WHERE upper(id) = ?2 AND upper(meeting_id) = ?1 AND accepted_at IS NOT NULL",
        params![key(id), key(run), now()],
    )?;
    if changed == 0 {
        return Err(PortError::Failed(format!(
            "meeting {id} has no summary {run}"
        )));
    }
    Ok(())
}

/// A run whose answer was refused: kept unaccepted, its MT condition in `last_error` (Nexus keeps no
/// `extraction_refusals` table).
pub fn refuse(
    conn: &Connection,
    id: Uuid,
    run: &ExtractionRun,
    condition: &str,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO extraction_runs (id, created_at, input_hash, job_id, last_error, meeting_id, model,
            prompt_version, provider, schema_version)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            new_key(),
            now(),
            run.input_hash,
            new_key(),
            condition,
            key(id),
            run.model,
            run.prompt_version,
            PROVIDER_CLAUDE,
            SCHEMA_VERSION
        ],
    )?;
    Ok(())
}

/// The newest run, when it was refused after every accepted one (MT's "Summary refused" / "The last one
/// was refused").
pub fn refusal(conn: &Connection, meeting: &str) -> rusqlite::Result<Option<Refusal>> {
    conn.query_row(
        "SELECT r.last_error,
            EXISTS (SELECT 1 FROM extraction_runs WHERE upper(meeting_id) = ?1 AND accepted_at IS NOT NULL)
         FROM extraction_runs r
         WHERE upper(r.meeting_id) = ?1 AND r.accepted_at IS NULL AND r.last_error IS NOT NULL
            AND r.created_at > coalesce((SELECT max(created_at) FROM extraction_runs
                WHERE upper(meeting_id) = ?1 AND accepted_at IS NOT NULL), '')
         ORDER BY r.created_at DESC LIMIT 1",
        params![meeting],
        |r| {
            Ok(Refusal {
                condition: r.get(0)?,
                last: r.get(1)?,
            })
        },
    )
    .optional()
}

/// An accepted run keeps what was mended in `last_error` (`mended no_such_turn=2 …`), which MT leaves empty
/// once a run is accepted: no column of its own, so the tables stay MT's.
const MENDED: &str = "mended";

pub fn mended_text(mended: &[Mend]) -> Option<String> {
    (!mended.is_empty()).then(|| {
        mended.iter().fold(MENDED.to_string(), |text, m| {
            format!("{text} {}={}", m.condition, m.count)
        })
    })
}

/// What was mended in an accepted run (`run` is its id).
pub fn mended(conn: &Connection, run: &str) -> rusqlite::Result<Vec<Mend>> {
    let text: Option<String> = conn
        .query_row(
            "SELECT last_error FROM extraction_runs WHERE id = ?1 AND accepted_at IS NOT NULL",
            params![run],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    let Some(rest) = text.as_deref().and_then(|t| t.strip_prefix(MENDED)) else {
        return Ok(Vec::new());
    };
    Ok(rest
        .split_whitespace()
        .filter_map(|pair| {
            let (condition, count) = pair.split_once('=')?;
            Some(Mend {
                condition: condition.into(),
                count: count.parse().ok()?,
            })
        })
        .collect())
}
