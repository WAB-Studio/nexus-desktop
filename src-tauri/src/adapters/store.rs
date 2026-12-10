//! Encrypted local database (RNF-06): SQLCipher, with a random key kept in the credential store.

use std::fmt::Display;
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use async_trait::async_trait;
use rusqlite::{Connection, Row, params};
use rusqlite_migration::{M, Migrations};
use serde::Serialize;
use uuid::Uuid;

use crate::core::command::Command;
use crate::core::outbox::{CommandStatus, HistoryEntry};
use crate::core::queue::QueuedText;
use crate::ports::{PortError, SecretStore, Store};

const KEY_NAME: &str = "store-key";

// Append-only: a released migration is never edited.
const MIGRATIONS: &[&str] = &[
    "CREATE TABLE commands (
        id BLOB PRIMARY KEY,
        module TEXT NOT NULL,
        action TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        saved_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
    );
    CREATE TABLE queue (
        id INTEGER PRIMARY KEY,
        text TEXT NOT NULL,
        saved_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
    );",
    // TimeLog (T10): the tracker's events (`app` NULL is away time) and the days already uploaded.
    "CREATE TABLE activity (
        id BLOB PRIMARY KEY,
        start_ms INTEGER NOT NULL,
        end_ms INTEGER NOT NULL,
        app TEXT,
        title TEXT NOT NULL,
        url TEXT
    );
    CREATE INDEX activity_end ON activity (end_ms);
    CREATE TABLE timelog_uploads (
        day TEXT PRIMARY KEY,
        uploaded_ms INTEGER NOT NULL
    );",
];

pub struct SqlCipherStore(Mutex<Connection>);

/// What an export writes, as JSON.
#[derive(Serialize)]
pub struct Export {
    commands: Vec<HistoryEntry>,
    queue: Vec<SavedText>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedText {
    text: String,
    saved_at: i64,
}

impl SqlCipherStore {
    /// Opens or creates the database. The key is generated on first run and never written to disk.
    pub fn open(path: &Path, secrets: &dyn SecretStore) -> Result<Self, PortError> {
        let key = match secrets.get(KEY_NAME)? {
            Some(key) => key,
            None => {
                let key = new_key()?;
                secrets.set(KEY_NAME, &key)?;
                key
            }
        };
        let mut conn = Connection::open(path)?;
        // Raw 256-bit key in hex: SQLCipher skips the key derivation.
        conn.execute_batch(&format!("PRAGMA key = \"x'{key}'\";"))?;
        // First read of the file: fails here if the key is wrong.
        Migrations::new(MIGRATIONS.iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut conn)
            .map_err(failed)?;
        Ok(Self(Mutex::new(conn)))
    }

    pub(super) fn conn(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Bytes the database takes (RF-42).
    pub fn size(&self) -> Result<i64, PortError> {
        let sql = "SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()";
        Ok(self.conn().query_row(sql, [], |row| row.get(0))?)
    }

    /// Every command and queued text saved between `from` and `to` (Unix ms, inclusive), oldest first (RF-42).
    pub fn export(&self, from: i64, to: i64) -> Result<Export, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, module, action, payload, status, saved_at FROM commands
             WHERE saved_at BETWEEN ?1 AND ?2 ORDER BY rowid",
        )?;
        let commands = stmt
            .query_map([from, to], history_entry)?
            .collect::<Result<_, _>>()?;
        let mut stmt = conn.prepare(
            "SELECT text, saved_at FROM queue WHERE saved_at BETWEEN ?1 AND ?2 ORDER BY id",
        )?;
        let queue = stmt
            .query_map([from, to], |row| {
                Ok(SavedText {
                    text: row.get(0)?,
                    saved_at: row.get(1)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        Ok(Export { commands, queue })
    }

    /// Deletes the history between `from` and `to` (Unix ms, inclusive) and returns how many commands went.
    /// Pending commands and the queue stay: they are work not yet done (RF-38, RF-39).
    pub fn delete(&self, from: i64, to: i64) -> Result<usize, PortError> {
        let conn = self.conn();
        let deleted = conn.execute(
            "DELETE FROM commands WHERE status != 'pending' AND saved_at BETWEEN ?1 AND ?2",
            [from, to],
        )?;
        // Gives the freed pages back, so the size shown goes down.
        conn.execute_batch("VACUUM")?;
        Ok(deleted)
    }

    /// Deletes every command, pending ones included, and queued text saved since `saved_at` (Unix ms): what a
    /// test run left (RNF-07).
    pub fn forget_since(&self, saved_at: i64) -> Result<(), PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM commands WHERE saved_at >= ?1", [saved_at])?;
        tx.execute("DELETE FROM queue WHERE saved_at >= ?1", [saved_at])?;
        tx.commit()?;
        Ok(())
    }

    /// Drops pending commands and queued text, never the history: the person chose to discard them to start a
    /// test run (RNF-07).
    pub fn discard_pending(&self) -> Result<(), PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM commands WHERE status = 'pending'", [])?;
        tx.execute("DELETE FROM queue", [])?;
        tx.commit()?;
        Ok(())
    }

    fn set_status(&self, id: Uuid, status: &str) -> Result<(), PortError> {
        let sql = "UPDATE commands SET status = ?1 WHERE id = ?2";
        self.conn().execute(sql, params![status, id])?;
        Ok(())
    }
}

#[async_trait]
impl Store for SqlCipherStore {
    async fn push_outbox(&self, command: &Command) -> Result<(), PortError> {
        self.conn().execute(
            "INSERT OR IGNORE INTO commands (id, module, action, payload) VALUES (?1, ?2, ?3, ?4)",
            params![command.id, command.module, command.action, command.payload],
        )?;
        Ok(())
    }

    async fn pending_outbox(&self) -> Result<Vec<Command>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, module, action, payload FROM commands WHERE status = 'pending' ORDER BY rowid",
        )?;
        let rows = stmt.query_map([], command)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    async fn mark_sent(&self, id: Uuid) -> Result<(), PortError> {
        self.set_status(id, "sent")
    }

    async fn mark_failed(&self, id: Uuid) -> Result<(), PortError> {
        self.set_status(id, "failed")
    }

    async fn history(&self) -> Result<Vec<HistoryEntry>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, module, action, payload, status, saved_at FROM commands ORDER BY rowid DESC",
        )?;
        let rows = stmt.query_map([], history_entry)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    async fn push_queue(&self, text: &str) -> Result<(), PortError> {
        self.conn()
            .execute("INSERT INTO queue (text) VALUES (?1)", [text])?;
        Ok(())
    }

    async fn queue(&self) -> Result<Vec<QueuedText>, PortError> {
        Ok(queued(&self.conn())?)
    }

    async fn remove_queue(&self, id: i64) -> Result<bool, PortError> {
        let removed = self
            .conn()
            .execute("DELETE FROM queue WHERE id = ?1", [id])?;
        Ok(removed > 0)
    }

    async fn mark_discarded(&self, id: Uuid) -> Result<(), PortError> {
        // Only a pending one: a command already sent keeps its status.
        self.conn().execute(
            "UPDATE commands SET status = 'discarded' WHERE id = ?1 AND status = 'pending'",
            params![id],
        )?;
        Ok(())
    }
}

impl From<rusqlite::Error> for PortError {
    fn from(e: rusqlite::Error) -> Self {
        failed(e)
    }
}

fn queued(conn: &Connection) -> rusqlite::Result<Vec<QueuedText>> {
    let mut stmt = conn.prepare("SELECT id, text FROM queue ORDER BY id")?;
    let rows = stmt.query_map([], |row| {
        Ok(QueuedText {
            id: row.get(0)?,
            text: row.get(1)?,
        })
    })?;
    rows.collect()
}

fn history_entry(row: &Row) -> rusqlite::Result<HistoryEntry> {
    Ok(HistoryEntry {
        command: command(row)?,
        status: match row.get_ref(4)?.as_str()? {
            "sent" => CommandStatus::Sent,
            "failed" => CommandStatus::Failed,
            "discarded" => CommandStatus::Discarded,
            _ => CommandStatus::Pending,
        },
        saved_at: row.get(5)?,
    })
}

fn command(row: &Row) -> rusqlite::Result<Command> {
    Ok(Command {
        id: row.get(0)?,
        module: row.get(1)?,
        action: row.get(2)?,
        payload: row.get(3)?,
    })
}

fn new_key() -> Result<String, PortError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(failed)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub(super) fn failed(e: impl Display) -> PortError {
    PortError::Failed(e.to_string())
}
