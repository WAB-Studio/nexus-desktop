//! Export and delete the local data by date range, by hand (RF-42, RNF-10): the commands history, the meetings
//! and TimeLog's activity. `from` and `to` are Unix ms, both included.

use rusqlite::Connection;
use serde::Serialize;
use uuid::Uuid;

use super::meeting_store::range::{self, ExportedMeeting};
use super::store::{SqlCipherStore, history_entry};
use crate::core::outbox::HistoryEntry;
use crate::ports::PortError;

/// What an export writes, as JSON.
#[derive(Serialize)]
pub struct Export {
    commands: Vec<HistoryEntry>,
    meetings: Vec<ExportedMeeting>,
    activity: Vec<ActivityRow>,
}

/// One TimeLog event; no `app` is away time.
#[derive(Serialize)]
struct ActivityRow {
    start_ms: i64,
    end_ms: i64,
    app: Option<String>,
    title: String,
    url: Option<String>,
}

/// What a delete took out of the database.
pub struct Deleted {
    pub commands: usize,
    /// Their folders are still on disk: they go only after the rows did.
    pub meetings: Vec<Uuid>,
}

impl SqlCipherStore {
    /// Everything saved in the range, oldest first.
    pub fn export(&self, from: i64, to: i64) -> Result<Export, PortError> {
        let conn = self.conn();
        Ok(Export {
            commands: commands(&conn, from, to)?,
            meetings: range::export(&conn, from, to)?,
            activity: activity(&conn, from, to)?,
        })
    }

    /// Deletes everything saved in the range in one transaction, but a command being sent and the meetings in
    /// `keep` (the ones recording or being processed). `mark` gets the meetings to delete before the commit, and
    /// an error from it deletes nothing.
    pub fn delete(
        &self,
        from: i64,
        to: i64,
        keep: &[Uuid],
        mark: impl FnOnce(&[Uuid]) -> std::io::Result<()>,
    ) -> Result<Deleted, PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let commands = tx.execute(
            "DELETE FROM commands WHERE status != 'pending' AND saved_at BETWEEN ?1 AND ?2",
            [from, to],
        )?;
        tx.execute(
            "DELETE FROM activity WHERE start_ms BETWEEN ?1 AND ?2",
            [from, to],
        )?;
        let meetings = range::delete(&tx, from, to, keep)?;
        mark(&meetings).map_err(|e| PortError::Failed(e.to_string()))?;
        tx.commit()?;
        Ok(Deleted { commands, meetings })
    }

    /// Gives the freed pages back, so the size shown goes down. It needs as much free disk as the database: when
    /// it can't, the rows are still deleted, so that is what the person is told.
    pub fn compact(&self) {
        if let Err(e) = self.conn().execute_batch("VACUUM") {
            log::warn!("database not compacted after a delete: {e}");
        }
    }
}

fn commands(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Vec<HistoryEntry>> {
    let mut stmt = conn.prepare(
        "SELECT id, module, action, payload, status, saved_at, labels, warnings FROM commands
         WHERE saved_at BETWEEN ?1 AND ?2 ORDER BY rowid",
    )?;
    stmt.query_map([from, to], history_entry)?.collect()
}

fn activity(conn: &Connection, from: i64, to: i64) -> rusqlite::Result<Vec<ActivityRow>> {
    let mut stmt = conn.prepare(
        "SELECT start_ms, end_ms, app, title, url FROM activity
         WHERE start_ms BETWEEN ?1 AND ?2 ORDER BY start_ms",
    )?;
    stmt.query_map([from, to], |r| {
        Ok(ActivityRow {
            start_ms: r.get(0)?,
            end_ms: r.get(1)?,
            app: r.get(2)?,
            title: r.get(3)?,
            url: r.get(4)?,
        })
    })?
    .collect()
}
