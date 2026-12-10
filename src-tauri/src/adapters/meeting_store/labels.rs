//! MT's labels tree (`labels.parent_id`), read and written as paths: `techsed/corresur`.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{key, new_key, now};
use crate::modules::meetings::directory::deepest;

/// Label id → its path.
pub fn paths(conn: &Connection) -> rusqlite::Result<BTreeMap<String, String>> {
    let mut stmt = conn.prepare("SELECT id, parent_id, name FROM labels")?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            (r.get::<_, Option<String>>(1)?, r.get::<_, String>(2)?),
        ))
    })?;
    let nodes: BTreeMap<String, (Option<String>, String)> = rows.collect::<Result<_, _>>()?;
    Ok(nodes
        .keys()
        .map(|id| (id.clone(), path(&nodes, id)))
        .collect())
}

pub(super) fn path(nodes: &BTreeMap<String, (Option<String>, String)>, id: &str) -> String {
    let mut parts = Vec::new();
    let mut at = Some(id.to_string());
    // MT keeps the tree at most three deep; the bound only guards against a cycle in copied rows.
    while let Some(id) = at.filter(|_| parts.len() < 8) {
        let Some((parent, name)) = nodes.get(&id) else {
            break;
        };
        parts.push(name.clone());
        at = parent.clone();
    }
    parts.reverse();
    parts.join("/")
}

/// The parts of a path, blanks left out, at most MT's three levels (Claude is asked for that, not bound to it).
fn parts(path: &str) -> impl Iterator<Item = &str> {
    path.split('/')
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .take(3)
}

/// A path that names a label: `/` or ` / ` names none, and would link the meeting to an empty id.
pub fn named(path: &str) -> bool {
    parts(path).next().is_some()
}

/// The id of the label at `path`, creating whatever part of it is missing.
pub fn ensure(conn: &Connection, path: &str) -> rusqlite::Result<String> {
    let mut parent: Option<String> = None;
    for name in parts(path) {
        let found = conn
            .query_row(
                "SELECT id FROM labels WHERE name = ?1 COLLATE NOCASE AND upper(parent_id) IS upper(?2)",
                params![name, parent],
                |r| r.get::<_, String>(0),
            )
            .optional()?;
        let id = match found {
            Some(id) => id,
            None => {
                let (id, now) = (new_key(), now());
                conn.execute(
                    "INSERT INTO labels (id, parent_id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
                    params![id, parent, name, now],
                )?;
                id
            }
        };
        parent = Some(id);
    }
    Ok(parent.unwrap_or_default())
}

/// The meeting's labels become exactly `paths`, only the deepest of each kept (MT's rule).
pub fn set(conn: &mut Connection, id: Uuid, paths: &[String]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let (meeting, now) = (key(id), now());
    tx.execute(
        "DELETE FROM meeting_labels WHERE meeting_id = ?1",
        params![meeting],
    )?;
    for path in deepest(paths).iter().filter(|p| named(p)) {
        let label = ensure(&tx, path)?;
        tx.execute(
            "INSERT OR IGNORE INTO meeting_labels (meeting_id, label_id, created_at) VALUES (?1, ?2, ?3)",
            params![meeting, label, now],
        )?;
    }
    tx.commit()
}
