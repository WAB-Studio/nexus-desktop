//! A meeting's summaries: every accepted extraction run, which one is shown, and choosing another, with
//! Meeting Transcriber's rule for the one that counts.

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{key, ms, now, uuid};
use crate::modules::meetings::model::SummaryVersion;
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
