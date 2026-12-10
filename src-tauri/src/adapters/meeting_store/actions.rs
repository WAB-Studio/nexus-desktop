//! What became of each action item of the summary shown (`action_item_progress`, MT's `ActionItemProgress`):
//! open, done or dropped, and whose it is; and its due date, corrected by hand.

use chrono::NaiveDate;
use rusqlite::{Connection, params};
use uuid::Uuid;

use super::{edit, key, now, runs};
use crate::modules::meetings::model::{ActionChange, ActionProgress};
use crate::ports::PortError;

/// One per action item of `run`, in their order; an item nobody touched is open and nobody's.
pub fn progress(conn: &Connection, run: &str) -> rusqlite::Result<Vec<ActionProgress>> {
    let mut stmt = conn.prepare(
        "SELECT a.ordinal, coalesce(p.state, 'open'), pe.display_name FROM action_items a
         LEFT JOIN action_item_progress p ON p.extraction_run_id = a.extraction_run_id AND p.ordinal = a.ordinal
         LEFT JOIN people pe ON pe.id = p.owner_person_id
         WHERE a.extraction_run_id = ?1 ORDER BY a.ordinal",
    )?;
    stmt.query_map(params![run], |r| {
        let state: String = r.get(1)?;
        Ok(ActionProgress {
            ordinal: r.get(0)?,
            state: serde_json::from_value(state.into()).unwrap_or_default(),
            owner: r.get(2)?,
        })
    })?
    .collect()
}

/// On the summary shown. An owner not among `people` becomes a person, as "Who is who" does.
pub fn set(
    conn: &mut Connection,
    id: Uuid,
    ordinal: u32,
    change: &ActionChange,
) -> Result<(), PortError> {
    let due = change
        .due_date
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty());
    if let Some(due) = due {
        NaiveDate::parse_from_str(due, "%Y-%m-%d")
            .map_err(|_| PortError::Failed(format!("not a date: {due}")))?;
    }
    let tx = conn.transaction()?;
    let run = runs::shown(&tx, &key(id))?
        .ok_or_else(|| PortError::Failed(format!("meeting {id} has no summary")))?;
    let changed = tx.execute(
        "UPDATE action_items SET due_date = ?3 WHERE extraction_run_id = ?1 AND ordinal = ?2",
        params![run, ordinal, due],
    )?;
    if changed == 0 {
        return Err(PortError::Failed(format!(
            "meeting {id} has no action item {ordinal}"
        )));
    }
    let now = now();
    let owner = match change.owner.as_deref().map(str::trim) {
        Some(name) if !name.is_empty() => Some(edit::person(&tx, name, &now)?),
        _ => None,
    };
    let state = serde_json::to_value(change.state)
        .ok()
        .and_then(|s| s.as_str().map(str::to_string))
        .unwrap_or_default();
    tx.execute(
        "INSERT INTO action_item_progress (extraction_run_id, ordinal, state, owner_person_id, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (extraction_run_id, ordinal) DO UPDATE SET state = excluded.state,
            owner_person_id = excluded.owner_person_id, updated_at = excluded.updated_at",
        params![run, ordinal, state, owner, now],
    )?;
    tx.commit()?;
    Ok(())
}
