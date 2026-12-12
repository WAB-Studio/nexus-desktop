//! MT's `nodex_notes`: where each meeting's note is in Nodex.

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{key, ms, uuid};
use crate::modules::meetings::sync::{NoteState, Removed, SentNote};

pub fn all(conn: &Connection) -> rusqlite::Result<Vec<NoteState>> {
    let mut stmt = conn.prepare(
        "SELECT n.meeting_id, n.title, n.synced_at, n.last_error, n.tries, s.state FROM nodex_notes n
         LEFT JOIN nexus_note_states s ON upper(s.meeting_id) = upper(n.meeting_id)",
    )?;
    stmt.query_map([], |r| {
        Ok(NoteState {
            id: uuid(&r.get::<_, String>(0)?),
            title: r.get(1)?,
            synced_at_ms: r.get::<_, Option<String>>(2)?.map(|at| ms(&at)),
            last_error: r.get(3)?,
            tries: r.get::<_, i64>(4)?.max(0) as u32,
            removed: r
                .get::<_, Option<String>>(5)?
                .as_deref()
                .and_then(removed_of),
        })
    })?
    .collect()
}

/// RF-65: the meetings whose note is no longer in Nodex. A meeting in Nodex has no row; it never loses its
/// `nodex_notes` link.
pub const STATES: &str = "CREATE TABLE nexus_note_states (
    meeting_id TEXT NOT NULL PRIMARY KEY,
    state TEXT NOT NULL CHECK (state IN ('trashed', 'gone')),
    at TEXT NOT NULL
);";

fn removed_of(state: &str) -> Option<Removed> {
    match state {
        "trashed" => Some(Removed::Trashed),
        "gone" => Some(Removed::Gone),
        _ => None,
    }
}

/// The note's state out of Nodex, and since when (ms); `None` while it is in Nodex.
pub fn removed(conn: &Connection, id: Uuid) -> rusqlite::Result<Option<(Removed, u64)>> {
    let row = conn
        .query_row(
            "SELECT state, at FROM nexus_note_states WHERE upper(meeting_id) = ?1",
            params![key(id)],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?;
    Ok(row.and_then(|(state, at)| Some((removed_of(&state)?, ms(&at)))))
}

/// `None`: the note is in Nodex again. The same state keeps the time it began.
pub fn set_removed(conn: &Connection, id: Uuid, removed: Option<Removed>) -> rusqlite::Result<()> {
    let state = match removed {
        None => {
            conn.execute(
                "DELETE FROM nexus_note_states WHERE upper(meeting_id) = ?1",
                params![key(id)],
            )?;
            return Ok(());
        }
        Some(Removed::Trashed) => "trashed",
        Some(Removed::Gone) => "gone",
    };
    conn.execute(
        "INSERT INTO nexus_note_states (meeting_id, state, at) VALUES (?1, ?2, ?3)
         ON CONFLICT (meeting_id) DO UPDATE SET state = excluded.state,
            at = CASE WHEN nexus_note_states.state = excluded.state THEN nexus_note_states.at ELSE excluded.at END",
        params![key(id), state, super::now()],
    )?;
    Ok(())
}

/// The id Nodex gave a note sent before Nexus kept ids, found by its title.
pub fn found(conn: &Connection, id: Uuid, note_id: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE nodex_notes SET note_id = ?2 WHERE upper(meeting_id) = ?1",
        params![key(id), note_id],
    )?;
    Ok(())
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
