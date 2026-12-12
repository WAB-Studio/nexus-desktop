//! RF-67's side of the store: the log table, what Settings › System › Log lists. Its lines are already redacted
//! (`logging::redact`) before they get here.

use rusqlite::params;
use serde::Serialize;

use super::store::SqlCipherStore;
use crate::ports::PortError;

/// A migration of the store.
pub const SCHEMA: &str = "CREATE TABLE app_log (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    level TEXT NOT NULL,
    area TEXT NOT NULL,
    message TEXT NOT NULL
);
CREATE INDEX app_log_at ON app_log (at);";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LogEntry {
    /// Unix ms.
    pub at: i64,
    /// `info`, `warn` or `error`.
    pub level: String,
    pub area: String,
    pub message: String,
}

impl SqlCipherStore {
    pub fn add_log(&self, entry: &LogEntry) -> Result<(), PortError> {
        self.conn().execute(
            "INSERT INTO app_log (at, level, area, message) VALUES (?1, ?2, ?3, ?4)",
            params![entry.at, entry.level, entry.area, entry.message],
        )?;
        Ok(())
    }

    /// Newest first, at most `limit`; `None` filters nothing.
    pub fn log_entries(
        &self,
        level: Option<&str>,
        area: Option<&str>,
        limit: i64,
    ) -> Result<Vec<LogEntry>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT at, level, area, message FROM app_log
             WHERE (?1 IS NULL OR level = ?1) AND (?2 IS NULL OR area = ?2)
             ORDER BY at DESC, id DESC LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![level, area, limit], |row| {
            Ok(LogEntry {
                at: row.get(0)?,
                level: row.get(1)?,
                area: row.get(2)?,
                message: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// The lines since `since` (Unix ms), oldest first, at most `limit`: the journey Settings copies.
    pub fn log_since(&self, since: i64, limit: i64) -> Result<Vec<LogEntry>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT at, level, area, message FROM
               (SELECT id, at, level, area, message FROM app_log WHERE at >= ?1 ORDER BY at DESC, id DESC LIMIT ?2)
             ORDER BY at, id",
        )?;
        let rows = stmt.query_map(params![since, limit], |row| {
            Ok(LogEntry {
                at: row.get(0)?,
                level: row.get(1)?,
                area: row.get(2)?,
                message: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// The areas that have lines, for the filter.
    pub fn log_areas(&self) -> Result<Vec<String>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT DISTINCT area FROM app_log ORDER BY area")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn clear_log(&self) -> Result<(), PortError> {
        self.conn().execute("DELETE FROM app_log", [])?;
        Ok(())
    }

    /// Deletes the lines from before `before` (Unix ms); returns how many.
    pub fn prune_log(&self, before: i64) -> Result<usize, PortError> {
        Ok(self
            .conn()
            .execute("DELETE FROM app_log WHERE at < ?1", [before])?)
    }
}
