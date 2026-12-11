//! The last answer of each read the main window shows (the Inbox, the reminders, the history, the sync jobs), kept in
//! the encrypted store so a window opened again shows it at once while it reads again (RF-07, RF-12). Only what views
//! show; never a key or a token.

use std::collections::BTreeMap;

use rusqlite::params;
use serde_json::Value;

use super::store::SqlCipherStore;
use crate::ports::PortError;

/// A migration of the store.
pub const SCHEMA: &str = "CREATE TABLE view_cache (key TEXT PRIMARY KEY, json TEXT NOT NULL);";

/// A larger answer isn't kept: the view just reads it, as on its first open.
pub const MAX_BYTES: usize = 512 * 1024;
const MAX_KEY: usize = 64;

impl SqlCipherStore {
    pub fn kept_views(&self) -> Result<BTreeMap<String, Value>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT key, json FROM view_cache")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        let mut views = BTreeMap::new();
        for row in rows {
            let (key, json) = row?;
            if let Ok(value) = serde_json::from_str(&json) {
                views.insert(key, value);
            }
        }
        Ok(views)
    }

    /// Over `MAX_BYTES` the older answer goes too, so a view never starts from one that is out of date.
    pub fn keep_view(&self, key: &str, value: &Value) -> Result<(), PortError> {
        if key.is_empty() || key.len() > MAX_KEY {
            return Err(PortError::Failed(format!("view cache key {key:?}")));
        }
        let json = value.to_string();
        let conn = self.conn();
        if json.len() > MAX_BYTES {
            conn.execute("DELETE FROM view_cache WHERE key = ?1", [key])?;
        } else {
            conn.execute(
                "INSERT INTO view_cache (key, json) VALUES (?1, ?2)
                 ON CONFLICT (key) DO UPDATE SET json = excluded.json",
                params![key, json],
            )?;
        }
        Ok(())
    }

    /// On sign-out, a deleted range or a test run's end: what was kept may show what is no longer there.
    pub fn forget_views(&self) -> Result<(), PortError> {
        self.conn().execute("DELETE FROM view_cache", [])?;
        Ok(())
    }
}
