//! MT's `nodex_notes`: where each meeting's note is in Nodex.

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{key, ms, uuid};
use crate::modules::meetings::sync::NoteState;

pub fn all(conn: &Connection) -> rusqlite::Result<Vec<NoteState>> {
    let mut stmt =
        conn.prepare("SELECT meeting_id, title, synced_at, last_error, tries FROM nodex_notes")?;
    stmt.query_map([], |r| {
        Ok(NoteState {
            id: uuid(&r.get::<_, String>(0)?),
            title: r.get(1)?,
            synced_at_ms: r.get::<_, Option<String>>(2)?.map(|at| ms(&at)),
            last_error: r.get(3)?,
            tries: r.get::<_, i64>(4)?.max(0) as u32,
        })
    })?
    .collect()
}

/// Nexus's own table beside MT's `nodex_notes`: the title and body Nodex has, which its `edit` needs (the old
/// body is the passage it replaces).
pub const SCHEMA: &str = "CREATE TABLE nexus_note_bodies (
    meeting_id TEXT NOT NULL PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL
);";

pub fn written(conn: &Connection, id: Uuid, title: &str, body: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO nexus_note_bodies (meeting_id, title, body) VALUES (?1, ?2, ?3)
         ON CONFLICT (meeting_id) DO UPDATE SET title = excluded.title, body = excluded.body",
        params![key(id), title, body],
    )?;
    Ok(())
}

/// The note Nodex has for the meeting: its title, and its body when Nexus kept it (notes sent before it did have
/// none). `None` when no note was written.
pub fn sent(conn: &Connection, id: Uuid) -> rusqlite::Result<Option<(String, Option<String>)>> {
    conn.query_row(
        "SELECT COALESCE(b.title, n.title), b.body FROM nodex_notes n
         LEFT JOIN nexus_note_bodies b ON upper(b.meeting_id) = upper(n.meeting_id)
         WHERE upper(n.meeting_id) = ?1 AND n.synced_at IS NOT NULL",
        params![key(id)],
        |r| {
            Ok((
                r.get::<_, Option<String>>(0)?.unwrap_or_default(),
                r.get(1)?,
            ))
        },
    )
    .optional()
}
