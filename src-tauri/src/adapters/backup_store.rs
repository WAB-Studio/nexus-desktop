//! RF-66's side of the store: the hot export of the whole store for a backup, the key change of a restored copy and
//! the meetings whose audio is already in Drive.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, params};

use super::store::SqlCipherStore;
use crate::ports::PortError;

/// A migration of the store.
pub const SCHEMA: &str = "CREATE TABLE backup_audio (
    meeting_id TEXT PRIMARY KEY,
    drive_id TEXT NOT NULL,
    uploaded_at TEXT NOT NULL
);";

impl SqlCipherStore {
    /// Copies the whole store into a new file at `path`, encrypted with `key` (64 hex digits), without the main
    /// window's kept answers nor studyAid's unsent time; never a plaintext copy. Returns the store's migration count,
    /// which the copy keeps.
    pub fn export_to(&self, path: &Path, key: &str) -> Result<i64, PortError> {
        let conn = self.conn();
        let target = path.to_string_lossy().to_string();
        conn.execute(
            "ATTACH DATABASE ?1 AS backup KEY ?2",
            params![target, format!("x'{key}'")],
        )?;
        let exported = export(&conn);
        // Detached even when the export failed, so the store goes on as it was.
        let detached = conn.execute_batch("DETACH DATABASE backup;");
        let version = exported?;
        detached?;
        Ok(version)
    }

    /// The meetings whose audio is in Drive, with its file id.
    pub fn backed_up_audio(&self) -> Result<Vec<(String, String)>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT meeting_id, drive_id FROM backup_audio")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn audio_backed_up(&self, meeting_id: &str, drive_id: &str) -> Result<(), PortError> {
        let sql = "INSERT INTO backup_audio (meeting_id, drive_id, uploaded_at) VALUES (?1, ?2, ?3)
                   ON CONFLICT (meeting_id) DO UPDATE SET drive_id = excluded.drive_id, uploaded_at = excluded.uploaded_at";
        let now = chrono::Utc::now().to_rfc3339();
        self.conn()
            .execute(sql, params![meeting_id, drive_id, now])?;
        Ok(())
    }

    pub fn audio_backup_gone(&self, meeting_id: &str) -> Result<(), PortError> {
        self.conn().execute(
            "DELETE FROM backup_audio WHERE meeting_id = ?1",
            [meeting_id],
        )?;
        Ok(())
    }

    /// Whether the meeting is still in the store and not deleted (`meetings.id` is the uppercase id).
    pub fn has_meeting(&self, meeting_id: &str) -> Result<bool, PortError> {
        let sql = "SELECT 1 FROM meetings WHERE id = ?1 AND deleted_at IS NULL";
        let found = self
            .conn()
            .query_row(sql, [meeting_id.to_uppercase()], |_| Ok(()))
            .optional()?;
        Ok(found.is_some())
    }
}

fn export(conn: &Connection) -> Result<i64, PortError> {
    conn.query_row("SELECT sqlcipher_export('backup')", [], |_| Ok(()))?;
    conn.execute("DELETE FROM backup.view_cache", [])?;
    // This PC still sends it: from a restored copy it would count twice.
    conn.execute("DELETE FROM backup.studyaid_time", [])?;
    // `sqlcipher_export` leaves the version behind; the migrations read it on the restored store.
    let version: i64 = conn.query_row("PRAGMA main.user_version", [], |row| row.get(0))?;
    conn.execute_batch(&format!("PRAGMA backup.user_version = {version};"))?;
    Ok(version)
}

/// A restored copy, opened with the key in its manifest, takes this PC's store key (both 64 hex digits).
pub fn rekey(path: &Path, from: &str, to: &str) -> Result<(), PortError> {
    let conn = Connection::open(path)?;
    conn.execute_batch(&format!("PRAGMA key = \"x'{from}'\";"))?;
    // First read: fails here if the key is wrong.
    conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(()))?;
    conn.execute_batch(&format!("PRAGMA rekey = \"x'{to}'\";"))?;
    Ok(())
}
