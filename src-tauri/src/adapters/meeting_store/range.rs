//! The meetings started in a date range, to export or delete by hand (RF-42, RNF-10).

use rusqlite::{Connection, Transaction};
use serde::Serialize;
use uuid::Uuid;

use super::{edit, read, uuid};
use crate::modules::meetings::model::{Detail, Turn};

/// A meeting as the export writes it: what its detail shows, and its transcript.
#[derive(Serialize)]
pub struct ExportedMeeting {
    #[serde(flatten)]
    detail: Detail,
    transcript: Vec<Turn>,
}

/// `started_at` is MT's ISO text: compared as Unix ms, so a range end past chrono's years still works.
fn started_between(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Vec<Uuid>> {
    let mut stmt = conn.prepare(
        "SELECT id FROM meetings
         WHERE round(unixepoch(started_at, 'subsec') * 1000) BETWEEN ?1 AND ?2 ORDER BY started_at",
    )?;
    stmt.query_map([from, to], |r| Ok(uuid(&r.get::<_, String>(0)?)))?
        .collect()
}

pub fn export(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Vec<ExportedMeeting>> {
    let mut meetings = Vec::new();
    for id in started_between(conn, from, to)? {
        if let Some(detail) = read::detail(conn, id)? {
            let transcript = read::turns(conn, id)?;
            meetings.push(ExportedMeeting { detail, transcript });
        }
    }
    Ok(meetings)
}

/// Deletes the rows of every meeting started in the range but those in `keep`, and returns the ones deleted.
pub fn delete(tx: &Transaction, from: i64, to: i64, keep: &[Uuid]) -> rusqlite::Result<Vec<Uuid>> {
    let mut gone = started_between(tx, from, to)?;
    gone.retain(|id| !keep.contains(id));
    for &id in &gone {
        edit::delete_rows(tx, id)?;
    }
    Ok(gone)
}
