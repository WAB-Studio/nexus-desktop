//! Nexus's own tables beside MT's (RF-45): the Inbox cards made from each meeting's action items, and the
//! meetings that already made theirs, so a summary made again or a restart never makes them twice.

use rusqlite::{Connection, Row, params};
use uuid::Uuid;

use super::{key, now, uuid};
use crate::modules::meetings::follow_ups::{FollowUp, State};

pub const SCHEMA: &str = "CREATE TABLE nexus_follow_ups (
    id TEXT NOT NULL PRIMARY KEY,
    meeting_id TEXT NOT NULL,
    meeting_title TEXT NOT NULL,
    kind TEXT NOT NULL,
    statement TEXT NOT NULL,
    due_date TEXT,
    amount_cents INTEGER NOT NULL,
    state TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE nexus_follow_ups_made (
    meeting_id TEXT NOT NULL PRIMARY KEY
);";

const COLUMNS: &str =
    "f.id, f.meeting_id, f.meeting_title, f.kind, f.statement, f.due_date, f.amount_cents, f.state";

/// Only for a meeting that made none yet.
pub fn propose(conn: &mut Connection, id: Uuid, items: &[FollowUp]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let first = tx.execute(
        "INSERT OR IGNORE INTO nexus_follow_ups_made (meeting_id) VALUES (?1)",
        params![key(id)],
    )? == 1;
    if first {
        let now = now();
        for item in items {
            tx.execute(
                "INSERT OR IGNORE INTO nexus_follow_ups
                 (id, meeting_id, meeting_title, kind, statement, due_date, amount_cents, state, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    key(item.id),
                    key(id),
                    item.meeting_title,
                    word(&item.kind),
                    item.statement,
                    item.due_date,
                    item.amount_cents as i64,
                    word(&item.state),
                    now
                ],
            )?;
        }
    }
    tx.commit()
}

/// The pending ones of meetings still kept, oldest first.
pub fn pending(conn: &Connection) -> rusqlite::Result<Vec<FollowUp>> {
    select(conn, "f.state = 'pending'", params![])
}

pub fn one(conn: &Connection, id: Uuid) -> rusqlite::Result<Option<FollowUp>> {
    select(conn, "f.id = ?1", params![key(id)]).map(|mut all| all.pop())
}

/// Accepted reminders due on or before `today` (`YYYY-MM-DD`).
pub fn due(conn: &Connection, today: &str) -> rusqlite::Result<Vec<FollowUp>> {
    select(
        conn,
        "f.state = 'accepted' AND f.kind = 'reminder' AND f.due_date <= ?1",
        params![today],
    )
}

/// `due_date`: a reminder's date as the person set it.
pub fn settle(
    conn: &Connection,
    id: Uuid,
    state: State,
    due_date: Option<&str>,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE nexus_follow_ups SET state = ?2, due_date = coalesce(?3, due_date) WHERE id = ?1",
        params![key(id), word(&state), due_date],
    )?;
    Ok(())
}

fn select(
    conn: &Connection,
    filter: &str,
    args: impl rusqlite::Params,
) -> rusqlite::Result<Vec<FollowUp>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM nexus_follow_ups f
         JOIN meetings m ON upper(m.id) = f.meeting_id AND m.lifecycle_state = 'active'
         WHERE {filter} ORDER BY f.created_at, f.meeting_id, f.rowid"
    ))?;
    stmt.query_map(args, row)?.collect()
}

fn row(r: &Row) -> rusqlite::Result<FollowUp> {
    Ok(FollowUp {
        id: uuid(&r.get::<_, String>(0)?),
        meeting_id: uuid(&r.get::<_, String>(1)?),
        meeting_title: r.get(2)?,
        kind: parse(r.get(3)?),
        statement: r.get(4)?,
        due_date: r.get(5)?,
        amount_cents: r.get::<_, i64>(6)?.max(0) as u64,
        state: parse(r.get(7)?),
    })
}

fn word(value: &impl serde::Serialize) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

fn parse<T: serde::de::DeserializeOwned + Default>(text: String) -> T {
    serde_json::from_value(text.into()).unwrap_or_default()
}
