//! Meetings settings › People and labels: people over `people`, `speaker_assignments` and `person_labels`. Foreign keys are off in
//! Nexus's connection, so a person's rows go with them by hand.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{key, labels, new_key, now, uuid};
use crate::modules::meetings::directory::{DirectoryError, Person, deepest, names_the_mic};
use crate::modules::meetings::model::ME;

/// Owner id (uppercase) → label ids, from a query that returns (owner, label).
pub(super) fn links(
    conn: &Connection,
    sql: &str,
) -> rusqlite::Result<BTreeMap<String, Vec<String>>> {
    let mut found: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut stmt = conn.prepare(sql)?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (owner, label) = row?;
        found.entry(owner.to_uppercase()).or_default().push(label);
    }
    Ok(found)
}

pub fn list(conn: &Connection) -> rusqlite::Result<Vec<Person>> {
    let paths = labels::paths(conn)?;
    let to_paths = |ids: Option<&Vec<String>>| {
        let found: Vec<String> = ids
            .into_iter()
            .flatten()
            .filter_map(|id| paths.get(id).cloned())
            .collect();
        deepest(&found)
    };
    let manual = links(conn, "SELECT person_id, label_id FROM person_labels")?;
    // MT's learned labels: read from the meetings every time, never stored.
    let heard = links(
        conn,
        "SELECT DISTINCT a.person_id, ml.label_id FROM speaker_assignments a
         JOIN meeting_labels ml ON upper(ml.meeting_id) = upper(a.meeting_id)",
    )?;
    let mut stmt = conn.prepare("SELECT id, display_name, is_me FROM people")?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, bool>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    // With nobody marked, the person called what the transcript calls the mic ("Me") is me (R5-22).
    let me = rows
        .iter()
        .find(|(_, _, me)| *me)
        .or_else(|| rows.iter().find(|(_, name, _)| names_the_mic(name)))
        .map(|(id, _, _)| id.clone());
    // My meetings also count the ones where the mic's voice spoke and was left unnamed: it is me.
    let mut count = conn.prepare(
        "SELECT COUNT(*) FROM (
            SELECT upper(meeting_id) FROM speaker_assignments WHERE upper(person_id) = upper(?1)
            UNION
            SELECT upper(u.meeting_id) FROM utterances u
            WHERE ?2 AND u.speaker_label = ?3 AND NOT EXISTS (
                SELECT 1 FROM speaker_assignments a
                WHERE upper(a.meeting_id) = upper(u.meeting_id) AND a.speaker_label = u.speaker_label))",
    )?;
    let mut people = Vec::with_capacity(rows.len());
    for (id, name, _) in rows {
        let me = me.as_deref() == Some(id.as_str());
        let owner = id.to_uppercase();
        let labels = to_paths(manual.get(&owner));
        let learned = if me {
            Vec::new() // I speak in every meeting: what they say says nothing about me
        } else {
            to_paths(heard.get(&owner))
                .into_iter()
                .filter(|path| !labels.contains(path))
                .collect()
        };
        people.push(Person {
            meetings: count.query_row(params![id, me, ME], |r| r.get(0))?,
            id: uuid(&id),
            name,
            me,
            labels,
            learned,
        });
    }
    people.sort_by_key(|p| (!p.me, p.name.to_lowercase()));
    Ok(people)
}

/// The trimmed name, refused when somebody else already has it: "Who is who" names voices by name.
fn free_name(
    conn: &Connection,
    name: &str,
    renaming: Option<Uuid>,
) -> Result<String, DirectoryError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(DirectoryError::Failed("a name is needed".into()));
    }
    let taken: Option<String> = conn
        .query_row(
            "SELECT display_name FROM people WHERE display_name = ?1 COLLATE NOCASE AND upper(id) IS NOT ?2",
            params![name, renaming.map(key)],
            |r| r.get(0),
        )
        .optional()?;
    match taken {
        Some(taken) => Err(DirectoryError::NameTaken(taken)),
        None => Ok(name.to_string()),
    }
}

pub fn add(conn: &Connection, name: &str) -> Result<Uuid, DirectoryError> {
    let name = free_name(conn, name, None)?;
    let (id, now) = (new_key(), now());
    conn.execute(
        "INSERT INTO people (id, created_at, display_name, is_me, updated_at) VALUES (?1, ?2, ?3, 0, ?2)",
        params![id, now, name],
    )?;
    Ok(uuid(&id))
}

pub fn rename(conn: &Connection, id: Uuid, name: &str) -> Result<(), DirectoryError> {
    let name = free_name(conn, name, Some(id))?;
    conn.execute(
        "UPDATE people SET display_name = ?2, updated_at = ?3 WHERE upper(id) = ?1",
        params![key(id), name, now()],
    )?;
    Ok(())
}

pub fn set_me(conn: &Connection, id: Uuid) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE people SET is_me = (upper(id) = ?1), updated_at = ?2 WHERE is_me = 1 OR upper(id) = ?1",
        params![key(id), now()],
    )?;
    Ok(())
}

pub fn merge(conn: &mut Connection, from: Uuid, into: Uuid) -> Result<(), DirectoryError> {
    if from == into {
        return Ok(());
    }
    let tx = conn.transaction()?;
    let (from, into_key) = (key(from), key(into));
    let into: String = tx
        .query_row(
            "SELECT id FROM people WHERE upper(id) = ?1",
            params![into_key],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| DirectoryError::Failed("that person is gone".into()))?;
    tx.execute(
        "UPDATE speaker_assignments SET person_id = ?2 WHERE upper(person_id) = ?1",
        params![from, into],
    )?;
    tx.execute(
        "INSERT OR IGNORE INTO person_labels (person_id, label_id, created_at)
         SELECT ?2, label_id, created_at FROM person_labels WHERE upper(person_id) = ?1",
        params![from, into],
    )?;
    tx.execute(
        "UPDATE people SET is_me = 1 WHERE upper(id) = ?2
         AND EXISTS (SELECT 1 FROM people WHERE upper(id) = ?1 AND is_me = 1)",
        params![from, into_key],
    )?;
    remove(&tx, &from)?;
    tx.commit()?;
    Ok(())
}

pub fn delete(conn: &mut Connection, id: Uuid) -> Result<(), DirectoryError> {
    let tx = conn.transaction()?;
    let person = key(id);
    let me: Option<bool> = tx
        .query_row(
            "SELECT is_me FROM people WHERE upper(id) = ?1",
            params![person],
            |r| r.get(0),
        )
        .optional()?;
    if me == Some(true) {
        return Err(DirectoryError::IsMe);
    }
    tx.execute(
        "DELETE FROM speaker_assignments WHERE upper(person_id) = ?1",
        params![person],
    )?;
    remove(&tx, &person)?;
    tx.commit()?;
    Ok(())
}

/// The person's row and their labels.
fn remove(conn: &Connection, person: &str) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM person_labels WHERE upper(person_id) = ?1",
        params![person],
    )?;
    conn.execute("DELETE FROM people WHERE upper(id) = ?1", params![person])?;
    Ok(())
}

/// Only the deepest of each path is kept, as MT does: `techsed/corresur` stands for `techsed` too.
pub fn set_labels(conn: &mut Connection, id: Uuid, paths: &[String]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let (person, now) = (key(id), now());
    tx.execute(
        "DELETE FROM person_labels WHERE upper(person_id) = ?1",
        params![person],
    )?;
    for path in deepest(paths).iter().filter(|p| labels::named(p)) {
        let label = labels::ensure(&tx, path)?;
        tx.execute(
            "INSERT OR IGNORE INTO person_labels (person_id, label_id, created_at) VALUES (?1, ?2, ?3)",
            params![person, label, now],
        )?;
    }
    tx.commit()
}
