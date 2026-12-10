//! MT's meeting types (`#Demo`): a flat list beside the projects tree, told apart regardless of case.
//! Foreign keys are off, so a type's links go with it by hand.

use std::collections::BTreeMap;

use rusqlite::{Connection, Transaction, params};
use uuid::Uuid;

use super::{key, new_key, now, uuid};
use crate::modules::meetings::directory::{DirectoryError, MeetingType, clean};

/// By name.
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<MeetingType>> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name,
            (SELECT COUNT(*) FROM meeting_type_links l JOIN meetings m ON upper(m.id) = upper(l.meeting_id)
             WHERE upper(l.meeting_type_id) = upper(t.id) AND m.lifecycle_state = 'active')
         FROM meeting_types t",
    )?;
    let mut types = stmt
        .query_map([], |r| {
            Ok(MeetingType {
                id: uuid(&r.get::<_, String>(0)?),
                name: r.get(1)?,
                meetings: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    types.sort_by_key(|t| t.name.to_lowercase());
    Ok(types)
}

/// The type called `name`, every letter's case ignored (the column folds ASCII only): (id, name).
fn named(conn: &Connection, name: &str) -> rusqlite::Result<Option<(String, String)>> {
    let mut stmt = conn.prepare("SELECT id, name FROM meeting_types")?;
    let name = name.to_lowercase();
    let found = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(found.into_iter().find(|(_, n)| n.to_lowercase() == name))
}

fn cleaned(name: &str) -> Result<String, DirectoryError> {
    Some(clean(name))
        .filter(|n| !n.is_empty())
        .ok_or_else(|| DirectoryError::Failed("a name is needed".into()))
}

fn create(conn: &Connection, name: &str) -> rusqlite::Result<String> {
    let (id, now) = (new_key(), now());
    conn.execute(
        "INSERT INTO meeting_types (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
        params![id, name, now],
    )?;
    Ok(id)
}

pub fn add(conn: &Connection, name: &str) -> Result<Uuid, DirectoryError> {
    let name = cleaned(name)?;
    if let Some((_, taken)) = named(conn, &name)? {
        return Err(DirectoryError::NameTaken(taken));
    }
    Ok(uuid(&create(conn, &name)?))
}

/// Renamed to another type's name, the two become one: its meetings take that type, and it goes.
pub fn rename(conn: &mut Connection, id: Uuid, name: &str) -> Result<(), DirectoryError> {
    let name = cleaned(name)?;
    let tx = conn.transaction()?;
    let id = key(id);
    match named(&tx, &name)?.filter(|(other, _)| other.to_uppercase() != id) {
        Some((same, _)) => {
            tx.execute(
                "INSERT OR IGNORE INTO meeting_type_links (meeting_id, meeting_type_id, created_at)
                 SELECT meeting_id, ?2, created_at FROM meeting_type_links WHERE upper(meeting_type_id) = ?1",
                params![id, same],
            )?;
            remove(&tx, &id)?;
        }
        None => {
            tx.execute(
                "UPDATE meeting_types SET name = ?2, updated_at = ?3 WHERE upper(id) = ?1",
                params![id, name, now()],
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}

pub fn delete(conn: &mut Connection, id: Uuid) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    remove(&tx, &key(id))?;
    tx.commit()
}

fn remove(tx: &Transaction, id: &str) -> rusqlite::Result<()> {
    tx.execute(
        "DELETE FROM meeting_type_links WHERE upper(meeting_type_id) = ?1",
        params![id],
    )?;
    tx.execute(
        "DELETE FROM meeting_types WHERE upper(id) = ?1",
        params![id],
    )?;
    Ok(())
}

/// The meeting's types become exactly `names`; a name no type has becomes one.
pub fn set(conn: &mut Connection, meeting: Uuid, names: &[String]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let (meeting, now) = (key(meeting), now());
    tx.execute(
        "DELETE FROM meeting_type_links WHERE upper(meeting_id) = ?1",
        params![meeting],
    )?;
    for name in names.iter().map(|n| clean(n)).filter(|n| !n.is_empty()) {
        let id = match named(&tx, &name)? {
            Some((id, _)) => id,
            None => create(&tx, &name)?,
        };
        tx.execute(
            "INSERT OR IGNORE INTO meeting_type_links (meeting_id, meeting_type_id, created_at) VALUES (?1, ?2, ?3)",
            params![meeting, id, now],
        )?;
    }
    tx.commit()
}

/// Meeting id (uppercase) → its type names, by name.
pub fn by_meeting(conn: &Connection) -> rusqlite::Result<BTreeMap<String, Vec<String>>> {
    let mut found: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut stmt = conn.prepare(
        "SELECT l.meeting_id, t.name FROM meeting_type_links l
         JOIN meeting_types t ON upper(t.id) = upper(l.meeting_type_id) ORDER BY t.name COLLATE NOCASE",
    )?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (meeting, name) = row?;
        found.entry(meeting.to_uppercase()).or_default().push(name);
    }
    Ok(found)
}
