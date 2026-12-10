//! MT's `nodex_notes`: where each meeting's note is in Nodex.

use rusqlite::Connection;

use super::{ms, uuid};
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
