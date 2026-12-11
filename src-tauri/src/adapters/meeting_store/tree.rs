//! Meetings settings › People and labels: MT's labels tree read with its counts and edited by id, with MT's rules (names
//! told apart regardless of case, three levels at most, moving onto a label of the same name merges
//! the two). Ids are compared uppercase; foreign keys are off, so what hangs off a label goes by hand.

use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{Connection, Transaction, params};
use uuid::Uuid;

use super::{key, labels, new_key, now, people, uuid};
use crate::modules::meetings::directory::{DirectoryError, LabelNode, MAX_DEPTH, clean};

/// Label id → (parent id, name), ids uppercase.
type Nodes = BTreeMap<String, (Option<String>, String)>;

/// What carries a label: its table and owner column.
const CARRIERS: [(&str, &str); 2] = [
    ("meeting_labels", "meeting_id"),
    ("person_labels", "person_id"),
];

fn nodes(conn: &Connection) -> rusqlite::Result<Nodes> {
    let mut stmt = conn.prepare("SELECT id, parent_id, name FROM labels")?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?.to_uppercase(),
            (
                r.get::<_, Option<String>>(1)?.map(|p| p.to_uppercase()),
                r.get::<_, String>(2)?,
            ),
        ))
    })?;
    rows.collect()
}

/// The labels above `id`, nearest first; bounded against a cycle in copied rows.
fn ancestors(nodes: &Nodes, id: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut at = nodes.get(id).and_then(|(parent, _)| parent.clone());
    while let Some(parent) = at.filter(|_| found.len() < 8) {
        at = nodes.get(&parent).and_then(|(p, _)| p.clone());
        found.push(parent);
    }
    found
}

/// `id` and every label inside it.
fn under(nodes: &Nodes, id: &str) -> Vec<String> {
    let mut found = vec![id.to_string()];
    let mut i = 0;
    while i < found.len() {
        let children: Vec<String> = nodes
            .iter()
            .filter(|(child, (parent, _))| {
                parent.as_deref() == Some(found[i].as_str()) && !found.contains(*child)
            })
            .map(|(child, _)| child.clone())
            .collect();
        found.extend(children);
        i += 1;
    }
    found
}

/// The label in `parent` called `name`, case ignored: (id, name).
fn named(nodes: &Nodes, parent: Option<&str>, name: &str) -> Option<(String, String)> {
    let name = name.to_lowercase();
    nodes
        .iter()
        .find(|(_, (p, n))| p.as_deref() == parent && n.to_lowercase() == name)
        .map(|(id, (_, n))| (id.clone(), n.clone()))
}

fn gone() -> DirectoryError {
    DirectoryError::Failed("that label is gone".into())
}

fn cleaned(name: &str) -> Result<String, DirectoryError> {
    Some(clean(name))
        .filter(|n| !n.is_empty())
        .ok_or_else(|| DirectoryError::Failed("a name is needed".into()))
}

pub fn list(conn: &Connection) -> rusqlite::Result<Vec<LabelNode>> {
    let nodes = nodes(conn)?;
    let mut held: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut stmt = conn.prepare(
        "SELECT ml.label_id, ml.meeting_id FROM meeting_labels ml
         JOIN meetings m ON upper(m.id) = upper(ml.meeting_id) WHERE m.lifecycle_state = 'active'",
    )?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (label, meeting) = row?;
        held.entry(label.to_uppercase())
            .or_default()
            .insert(meeting.to_uppercase());
    }
    let mut tree: Vec<LabelNode> = nodes
        .iter()
        .map(|(id, (parent, name))| {
            let inside = under(&nodes, id);
            let meetings: BTreeSet<&String> = inside
                .iter()
                .filter_map(|l| held.get(l))
                .flatten()
                .collect();
            LabelNode {
                id: uuid(id),
                parent_id: parent.as_deref().map(uuid),
                name: name.clone(),
                path: labels::path(&nodes, id),
                depth: ancestors(&nodes, id).len(),
                meetings: meetings.len() as u32,
                inside: inside.len() as u32 - 1,
            }
        })
        .collect();
    // Part by part, so a parent's children follow it right away.
    tree.sort_by_key(|l| l.path.split('/').map(str::to_lowercase).collect::<Vec<_>>());
    Ok(tree)
}

pub fn add(conn: &Connection, parent: Option<Uuid>, name: &str) -> Result<Uuid, DirectoryError> {
    let name = cleaned(name)?;
    let nodes = nodes(conn)?;
    let parent = parent.map(key);
    if let Some(parent) = &parent {
        if !nodes.contains_key(parent) {
            return Err(gone());
        }
        if ancestors(&nodes, parent).len() >= MAX_DEPTH {
            return Err(DirectoryError::TooDeep);
        }
    }
    if let Some((_, taken)) = named(&nodes, parent.as_deref(), &name) {
        return Err(DirectoryError::NameTaken(taken));
    }
    let (id, now) = (new_key(), now());
    conn.execute(
        "INSERT INTO labels (id, parent_id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![id, parent, name, now],
    )?;
    Ok(uuid(&id))
}

pub fn rename(conn: &Connection, id: Uuid, name: &str) -> Result<(), DirectoryError> {
    let name = cleaned(name)?;
    let nodes = nodes(conn)?;
    let id = key(id);
    let (parent, _) = nodes.get(&id).ok_or_else(gone)?;
    if let Some((other, taken)) = named(&nodes, parent.as_deref(), &name)
        && other != id
    {
        return Err(DirectoryError::NameTaken(taken));
    }
    conn.execute(
        "UPDATE labels SET name = ?2, updated_at = ?3 WHERE upper(id) = ?1",
        params![id, name, now()],
    )?;
    Ok(())
}

/// With everything inside it; onto a label of the same name the two merge (MT's `Place`).
pub fn move_to(
    conn: &mut Connection,
    id: Uuid,
    parent: Option<Uuid>,
) -> Result<(), DirectoryError> {
    let tx = conn.transaction()?;
    let nodes = nodes(&tx)?;
    let (id, parent) = (key(id), parent.map(key));
    if !nodes.contains_key(&id) {
        return Err(gone());
    }
    let moved = under(&nodes, &id);
    if let Some(parent) = &parent {
        if moved.contains(parent) {
            return Err(DirectoryError::InsideItself);
        }
        if !nodes.contains_key(parent) {
            return Err(gone());
        }
    }
    // The whole subtree goes with it, so its deepest label is what must still fit.
    let depth = |l: &str| ancestors(&nodes, l).len();
    let top = parent.as_deref().map_or(0, |p| depth(p) + 1);
    let reach = moved.iter().map(|l| depth(l.as_str())).max().unwrap_or(0) - depth(id.as_str());
    if top + reach > MAX_DEPTH {
        return Err(DirectoryError::TooDeep);
    }
    place(&tx, &id, parent.as_deref())?;
    for (table, owner) in CARRIERS {
        prune(&tx, table, owner)?;
    }
    tx.commit()?;
    Ok(())
}

/// Moves `id` into `parent`, or merges it into the label of the same name there: what it holds goes
/// to that one (its sub-labels merging the same way one level down), then it is deleted.
fn place(tx: &Transaction, id: &str, parent: Option<&str>) -> rusqlite::Result<()> {
    let nodes = nodes(tx)?;
    let name = nodes.get(id).map(|(_, n)| n.clone()).unwrap_or_default();
    let Some((same, _)) = named(&nodes, parent, &name).filter(|(other, _)| other != id) else {
        tx.execute(
            "UPDATE labels SET parent_id = ?2, updated_at = ?3 WHERE upper(id) = ?1",
            params![id, parent, now()],
        )?;
        return Ok(());
    };
    let children: Vec<String> = nodes
        .iter()
        .filter(|(_, (p, _))| p.as_deref() == Some(id))
        .map(|(child, _)| child.clone())
        .collect();
    for child in children {
        place(tx, &child, Some(same.as_str()))?;
    }
    for (table, owner) in CARRIERS {
        tx.execute(
            &format!(
                "INSERT OR IGNORE INTO {table} ({owner}, label_id, created_at)
                 SELECT {owner}, ?2, created_at FROM {table} WHERE upper(label_id) = ?1"
            ),
            params![id, same],
        )?;
        tx.execute(
            &format!("DELETE FROM {table} WHERE upper(label_id) = ?1"),
            params![id],
        )?;
    }
    tx.execute(
        "UPDATE terminology_corrections SET label_id = ?2 WHERE upper(label_id) = ?1",
        params![id, same],
    )?;
    tx.execute("DELETE FROM labels WHERE upper(id) = ?1", params![id])?;
    Ok(())
}

/// A meeting or person that also carries a label's parent holds it twice, once implied: only the
/// deepest of each path stays.
fn prune(tx: &Transaction, table: &str, owner: &str) -> rusqlite::Result<()> {
    let nodes = nodes(tx)?;
    let held = people::links(tx, &format!("SELECT {owner}, label_id FROM {table}"))?;
    for (who, labels) in held {
        let labels: Vec<String> = labels.iter().map(|l| l.to_uppercase()).collect();
        let implied = labels.iter().filter(|l| {
            labels
                .iter()
                .any(|other| ancestors(&nodes, other).contains(*l))
        });
        for label in implied {
            tx.execute(
                &format!("DELETE FROM {table} WHERE upper({owner}) = ?1 AND upper(label_id) = ?2"),
                params![who, label],
            )?;
        }
    }
    Ok(())
}

/// With what is inside it, and the links and corrections kept to them; the meetings stay.
pub fn delete(conn: &mut Connection, id: Uuid) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let nodes = nodes(&tx)?;
    let id = key(id);
    if nodes.contains_key(&id) {
        for label in under(&nodes, &id) {
            for table in ["meeting_labels", "person_labels", "terminology_corrections"] {
                tx.execute(
                    &format!("DELETE FROM {table} WHERE upper(label_id) = ?1"),
                    params![label],
                )?;
            }
            tx.execute("DELETE FROM labels WHERE upper(id) = ?1", params![label])?;
        }
    }
    tx.commit()
}
