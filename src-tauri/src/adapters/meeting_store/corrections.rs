//! MT's `terminology_corrections`: the scope is a meeting id, a label id or neither (everywhere), and
//! `match_mode` is its enum in snake case (`exact`, `ignore_case`), as MT writes it.

use rusqlite::{Connection, params};
use uuid::Uuid;

use super::{key, labels, now, uuid};
use crate::modules::meetings::corrections::{Correction, MatchMode, Scope};

pub fn all(conn: &Connection) -> rusqlite::Result<Vec<Correction>> {
    let paths = labels::paths(conn)?;
    let mut stmt = conn.prepare(
        "SELECT c.id, c.wrong_text, c.correct_text, c.match_mode, c.label_id, c.meeting_id, m.title
         FROM terminology_corrections c LEFT JOIN meetings m ON upper(m.id) = upper(c.meeting_id)
         ORDER BY c.created_at",
    )?;
    stmt.query_map([], |r| {
        let label: Option<String> = r.get(4)?;
        let meeting: Option<String> = r.get(5)?;
        let scope = match (label, meeting) {
            (_, Some(id)) => Scope::Meeting {
                id: uuid(&id),
                title: r.get(6)?,
            },
            (Some(label), None) => Scope::Label {
                path: paths.get(&label).cloned().unwrap_or_default(),
            },
            (None, None) => Scope::Everywhere,
        };
        Ok(Correction {
            id: uuid(&r.get::<_, String>(0)?),
            wrong: r.get(1)?,
            right: r.get(2)?,
            match_mode: match r.get::<_, String>(3)?.as_str() {
                "exact" => MatchMode::Exact,
                _ => MatchMode::IgnoreCase,
            },
            scope,
        })
    })?
    .collect()
}

/// Inserts it, or changes the row with its id (keeping when it was made).
pub fn save(conn: &Connection, c: &Correction) -> rusqlite::Result<()> {
    let (label, meeting) = match &c.scope {
        Scope::Everywhere => (None, None),
        Scope::Label { path } => (Some(labels::ensure(conn, path)?), None),
        Scope::Meeting { id, .. } => (None, Some(key(*id))),
    };
    let mode = match c.match_mode {
        MatchMode::Exact => "exact",
        MatchMode::IgnoreCase => "ignore_case",
    };
    conn.execute(
        "INSERT INTO terminology_corrections
            (id, wrong_text, correct_text, match_mode, label_id, meeting_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (id) DO UPDATE SET wrong_text = excluded.wrong_text,
            correct_text = excluded.correct_text, match_mode = excluded.match_mode,
            label_id = excluded.label_id, meeting_id = excluded.meeting_id",
        params![
            key(c.id),
            c.wrong.trim(),
            c.right.trim(),
            mode,
            label,
            meeting,
            now()
        ],
    )?;
    Ok(())
}

pub fn delete(conn: &Connection, id: Uuid) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM terminology_corrections WHERE upper(id) = ?1",
        params![key(id)],
    )?;
    Ok(())
}
