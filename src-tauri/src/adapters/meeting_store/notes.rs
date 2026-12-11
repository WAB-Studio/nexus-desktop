//! MT's `nodex_notes`: where each meeting's note is in Nodex.

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{key, ms, uuid};
use crate::modules::meetings::sync::{NoteState, SentNote};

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

/// The note Nodex has for the meeting: its title, the id Nodex gave it, and its body when Nexus kept it (notes sent
/// before it did have none). `None` when no note was written.
pub fn sent(conn: &Connection, id: Uuid) -> rusqlite::Result<Option<SentNote>> {
    conn.query_row(
        "SELECT COALESCE(b.title, n.title), n.note_id, b.body FROM nodex_notes n
         LEFT JOIN nexus_note_bodies b ON upper(b.meeting_id) = upper(n.meeting_id)
         WHERE upper(n.meeting_id) = ?1 AND n.synced_at IS NOT NULL",
        params![key(id)],
        |r| {
            Ok(SentNote {
                title: r.get::<_, Option<String>>(0)?.unwrap_or_default(),
                note_id: r.get(1)?,
                body: r.get(2)?,
            })
        },
    )
    .optional()
}

/// R4-02: an edit of the note waits for Nodex (`next_try_at`, MT's column for it), or no longer does. A note never
/// written gets its row here, with no title yet.
pub fn wait(conn: &Connection, id: Uuid, waiting: bool) -> rusqlite::Result<()> {
    let since = waiting.then(super::now);
    conn.execute(
        "INSERT INTO nodex_notes (meeting_id, tries, next_try_at) VALUES (?1, 0, ?2)
         ON CONFLICT (meeting_id) DO UPDATE SET next_try_at = excluded.next_try_at",
        params![key(id), since],
    )?;
    Ok(())
}

/// The meetings whose note waits for Nodex.
pub fn waiting(conn: &Connection) -> rusqlite::Result<Vec<Uuid>> {
    let mut stmt =
        conn.prepare("SELECT meeting_id FROM nodex_notes WHERE next_try_at IS NOT NULL")?;
    stmt.query_map([], |r| Ok(uuid(&r.get::<_, String>(0)?)))?
        .collect()
}

/// Another meeting's note has this title already (R4-10): Nodex keeps one note per title.
pub fn title_taken(conn: &Connection, id: Uuid, title: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM nodex_notes n
            LEFT JOIN nexus_note_bodies b ON upper(b.meeting_id) = upper(n.meeting_id)
            WHERE upper(n.meeting_id) != ?1 AND lower(COALESCE(b.title, n.title)) = lower(?2))",
        params![key(id), title],
        |r| r.get(0),
    )
}

/// RF-64: the meeting no longer has a note in Nodex. Its outbox command (the meeting's id, `note::command`) goes too, or
/// the outbox would take a new note as already sent.
pub fn forget(conn: &mut Connection, id: Uuid) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for table in ["nodex_notes", "nexus_note_bodies"] {
        tx.execute(
            &format!("DELETE FROM {table} WHERE upper(meeting_id) = ?1"),
            params![key(id)],
        )?;
    }
    tx.execute("DELETE FROM commands WHERE id = ?1", params![id])?;
    tx.commit()
}
