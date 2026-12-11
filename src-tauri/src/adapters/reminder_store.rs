//! RF-62: reminders in the encrypted store.

use rusqlite::{Row, params};
use uuid::Uuid;

use super::store::SqlCipherStore;
use crate::ports::PortError;
use crate::ports::reminders::{Reminder, ReminderStore};

/// A migration of the store: `rung` once its notification was shown.
pub const SCHEMA: &str = "CREATE TABLE reminders (
    id BLOB PRIMARY KEY,
    text TEXT NOT NULL,
    at_ms INTEGER NOT NULL,
    alarm INTEGER NOT NULL,
    from_claude INTEGER NOT NULL,
    rung INTEGER NOT NULL DEFAULT 0,
    saved_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);
CREATE INDEX reminders_due ON reminders (rung, at_ms);";

impl ReminderStore for SqlCipherStore {
    fn add_reminder(&self, r: &Reminder) -> Result<bool, PortError> {
        let sql = "INSERT INTO reminders (id, text, at_ms, alarm, from_claude) VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT (id) DO NOTHING";
        let added = self
            .conn()
            .execute(sql, params![r.id, r.text, r.at_ms, r.alarm, r.from_claude])?;
        Ok(added > 0)
    }

    fn upcoming_reminders(&self) -> Result<Vec<Reminder>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, text, at_ms, alarm, from_claude FROM reminders WHERE rung = 0 ORDER BY at_ms",
        )?;
        let rows = stmt.query_map([], reminder)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn move_reminder(&self, id: Uuid, at_ms: i64) -> Result<bool, PortError> {
        let sql = "UPDATE reminders SET at_ms = ?1, rung = 0 WHERE id = ?2";
        Ok(self.conn().execute(sql, params![at_ms, id])? > 0)
    }

    fn mark_rung(&self, id: Uuid) -> Result<(), PortError> {
        self.conn()
            .execute("UPDATE reminders SET rung = 1 WHERE id = ?1", [id])?;
        Ok(())
    }

    fn delete_reminder(&self, id: Uuid) -> Result<(), PortError> {
        self.conn()
            .execute("DELETE FROM reminders WHERE id = ?1", [id])?;
        Ok(())
    }

    fn forget_rung(&self) -> Result<(), PortError> {
        self.conn()
            .execute("DELETE FROM reminders WHERE rung = 1", [])?;
        Ok(())
    }
}

fn reminder(row: &Row) -> rusqlite::Result<Reminder> {
    Ok(Reminder {
        id: row.get(0)?,
        text: row.get(1)?,
        at_ms: row.get(2)?,
        alarm: row.get(3)?,
        from_claude: row.get(4)?,
    })
}
