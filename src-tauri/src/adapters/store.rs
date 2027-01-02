//! Encrypted local database (RNF-06): SQLCipher, with a random key kept in the credential store.

use std::fmt::Display;
use std::path::Path;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use async_trait::async_trait;
use rusqlite::{Connection, Row, params};
use rusqlite_migration::{M, MigrationDefinitionError, Migrations};
use uuid::Uuid;

use crate::core::command::{Command, Labels};
use crate::core::outbox::{CommandStatus, HistoryEntry};
use crate::ports::{InboxNote, InboxNotes, NoticeMemory, PortError, SecretStore, Store};

/// The store's key in the credential store.
pub const KEY_NAME: &str = "store-key";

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
    // RF-38, RF-39 by Wilson's decision: no queue of free text, and nothing waits in the outbox to be retried. What
    // an older version left waiting was never sent, so the history says failed.
    "DROP TABLE queue;
    UPDATE commands SET status = 'failed' WHERE status IN ('pending', 'discarded');",
    // RF-09: the names and currencies the card showed, for the history.
    "ALTER TABLE commands ADD COLUMN labels TEXT NOT NULL DEFAULT '{}';",
    // RF-28 to RF-33: the meetings, in Meeting Transcriber's tables.
    super::meeting_store::SCHEMA,
    // RF-28: what a recording's channels moved to mid-meeting, in Meeting Transcriber's table.
    super::meeting_store::SOURCE_CHANGES,
    // RF-32: what each meeting's Nodex note says now, so a new summary edits it even after the history is deleted.
    super::meeting_store::NOTE_BODIES,
    // RF-36: the conditions a background loop already notified, so a restart or an update doesn't repeat them.
    "CREATE TABLE notified (
        kind TEXT PRIMARY KEY,
        at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
    );",
    // RF-11: the app's warnings on what it wrote, as a JSON list of messages.
    "ALTER TABLE commands ADD COLUMN warnings TEXT NOT NULL DEFAULT '[]';",
    // RF-46: Nexus' own Inbox items (a subscription renewing or getting dearer), kept until dismissed.
    "CREATE TABLE inbox_notes (
        kind TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
    );",
    // RF-45: studyAid's sessions; `sent` once TimeLog took the finished one.
    "CREATE TABLE study_sessions (
        id TEXT PRIMARY KEY,
        course TEXT NOT NULL,
        start_ms INTEGER NOT NULL,
        end_ms INTEGER NOT NULL,
        seconds INTEGER NOT NULL,
        finished INTEGER NOT NULL,
        sent INTEGER NOT NULL DEFAULT 0
    );",
    // RNF-07: the meetings a test run recorded, so they are deleted even after their folder is gone.
    "CREATE TABLE test_meetings (id TEXT PRIMARY KEY);",
    // RF-55: the person's own "Hey Nexus" clips and the verifier trained on them.
    super::wake_store::SCHEMA,
    // RF-60: what studyAid said of the week when it was last read, as JSON.
    "CREATE TABLE study_goals (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        goals TEXT NOT NULL
    );",
    // RF-62: reminders and alarms.
    super::reminder_store::SCHEMA,
    // RF-07, RF-12: the last answer of each read the main window shows.
    super::view_cache::SCHEMA,
    // RF-65: each meeting's note in Nodex's trash or gone from it.
    super::meeting_store::NOTE_STATES,
    // RF-66: the meetings whose audio is already in the person's Drive.
    super::backup_store::SCHEMA,
    // RF-67: the log table Settings lists.
    super::log_store::SCHEMA,
    // RF-34: what the student did in studyAid and its server doesn't have yet.
    super::studyaid_store::SCHEMA,
    // RF-35: what the student said, until the server has it.
    super::studyaid_store::RECORDINGS,
];

/// How many migrations this version knows: a backup from a newer store is not restored (RF-66).
pub fn migrations() -> usize {
    MIGRATIONS.len()
}

pub struct SqlCipherStore {
    conn: Mutex<Connection>,
    /// When the test run going on started (Unix ms), 0 with none (RNF-07).
    test_since: AtomicI64,
}

impl SqlCipherStore {
    /// Opens or creates the database. The key is generated on first run and never written to disk.
    pub fn open(path: &Path, secrets: &dyn SecretStore) -> Result<Self, PortError> {
        let key = match secrets.get(KEY_NAME)? {
            Some(key) => key,
            // A new key would never open it, and would take the place of the right one if that came back.
            None if path.exists() => {
                return Err(PortError::Failed(format!(
                    "{} exists but its key is not in the credential store",
                    path.display()
                )));
            }
            None => {
                let key = new_key()?;
                secrets.set(KEY_NAME, &key)?;
                key
            }
        };
        let mut conn = Connection::open(path)?;
        // Raw 256-bit key in hex: SQLCipher skips the key derivation.
        conn.execute_batch(&format!("PRAGMA key = \"x'{key}'\";"))?;
        // First read of the file: fails here if the key is wrong. Each run of migrations is one transaction, so
        // one that fails midway leaves the file as it was.
        match Migrations::new(MIGRATIONS.iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut conn)
        {
            Ok(()) => {}
            // A newer Nexus ran here and an older one was installed over it: migrations only add (append-only,
            // columns with defaults), so this version still works with the tables it knows instead of not starting.
            Err(rusqlite_migration::Error::MigrationDefinition(
                MigrationDefinitionError::DatabaseTooFarAhead,
            )) => log::warn!("the database is from a newer Nexus; opened as it is"),
            Err(e) => return Err(failed(e)),
        }
        // Nothing is being sent yet: a command left pending by a crash or a cut power was never confirmed by its
        // app, and as pending it could never be deleted (RF-42).
        conn.execute(
            "UPDATE commands SET status = 'failed' WHERE status = 'pending'",
            [],
        )?;
        Ok(Self {
            conn: Mutex::new(conn),
            test_since: AtomicI64::new(0),
        })
    }

    pub(super) fn conn(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Bytes the database takes (RF-42).
    pub fn size(&self) -> Result<i64, PortError> {
        let sql = "SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()";
        Ok(self.conn().query_row(sql, [], |row| row.get(0))?)
    }

    /// Deletes every command, Inbox note and reminder saved since `saved_at` (Unix ms): what a test run left (RNF-07).
    pub fn forget_since(&self, saved_at: i64) -> Result<(), PortError> {
        let conn = self.conn();
        conn.execute("DELETE FROM commands WHERE saved_at >= ?1", [saved_at])?;
        conn.execute("DELETE FROM inbox_notes WHERE at >= ?1", [saved_at])?;
        conn.execute("DELETE FROM reminders WHERE saved_at >= ?1", [saved_at])?;
        // What the views kept during the run came from the fakes.
        conn.execute("DELETE FROM view_cache", [])?;
        super::studyaid_store::forget_test(&conn)?;
        Ok(())
    }

    /// Whether a test run is going on.
    pub(super) fn in_test_run(&self) -> bool {
        self.test_since.load(Ordering::SeqCst) > 0
    }

    /// A test run started at `since` (Unix ms), or ended with `None`.
    pub fn set_test_run(&self, since: Option<i64>) {
        self.test_since.store(since.unwrap_or(0), Ordering::SeqCst);
    }

    fn set_status(&self, id: Uuid, status: &str) -> Result<(), PortError> {
        let sql = "UPDATE commands SET status = ?1 WHERE id = ?2";
        self.conn().execute(sql, params![status, id])?;
        Ok(())
    }
}

#[async_trait]
impl Store for SqlCipherStore {
    async fn push_outbox(&self, command: &Command) -> Result<bool, PortError> {
        let conn = self.conn();
        // A command saved before the test run would go to the fakes and, being older, outlive the run as sent: a real
        // expense lost. It waits, failed, until the test MCP is off.
        let since = self.test_since.load(Ordering::SeqCst);
        let sql = "SELECT EXISTS (SELECT 1 FROM commands WHERE id = ?1 AND saved_at < ?2)";
        if since > 0 && conn.query_row(sql, params![command.id, since], |row| row.get(0))? {
            return Err(PortError::Failed(
                "saved before the test run: retry it once the test MCP is off".into(),
            ));
        }
        let changed = conn.execute(
            "INSERT INTO commands (id, module, action, payload) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (id) DO UPDATE SET payload = excluded.payload, status = 'pending'
             WHERE status != 'sent'",
            params![command.id, command.module, command.action, command.payload],
        )?;
        Ok(changed > 0)
    }

    async fn mark_sent(&self, id: Uuid, warnings: &[String]) -> Result<(), PortError> {
        let warnings = serde_json::to_string(warnings).map_err(failed)?;
        let sql = "UPDATE commands SET status = 'sent', warnings = ?1 WHERE id = ?2";
        self.conn().execute(sql, params![warnings, id])?;
        Ok(())
    }

    async fn mark_failed(&self, id: Uuid) -> Result<(), PortError> {
        self.set_status(id, "failed")
    }

    async fn save_labels(&self, id: Uuid, labels: &Labels) -> Result<(), PortError> {
        let labels = serde_json::to_string(labels).map_err(failed)?;
        let sql = "UPDATE commands SET labels = ?1 WHERE id = ?2";
        self.conn().execute(sql, params![labels, id])?;
        Ok(())
    }

    async fn history(&self) -> Result<Vec<HistoryEntry>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, module, action, payload, status, saved_at, labels, warnings FROM commands ORDER BY rowid DESC",
        )?;
        let rows = stmt.query_map([], history_entry)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

impl NoticeMemory for SqlCipherStore {
    fn first_notice(&self, kind: &str) -> Result<bool, PortError> {
        let sql = "INSERT INTO notified (kind) VALUES (?1) ON CONFLICT (kind) DO NOTHING";
        Ok(self.conn().execute(sql, [kind])? > 0)
    }

    fn forget_notice(&self, kind: &str) -> Result<(), PortError> {
        self.conn()
            .execute("DELETE FROM notified WHERE kind = ?1", [kind])?;
        Ok(())
    }
}

impl InboxNotes for SqlCipherStore {
    fn add_note(&self, kind: &str, title: &str, body: &str) -> Result<(), PortError> {
        let sql = "INSERT INTO inbox_notes (kind, title, body) VALUES (?1, ?2, ?3) ON CONFLICT (kind) DO NOTHING";
        self.conn().execute(sql, [kind, title, body])?;
        Ok(())
    }

    fn notes(&self) -> Result<Vec<InboxNote>, PortError> {
        let conn = self.conn();
        let mut stmt =
            conn.prepare("SELECT kind, title, body FROM inbox_notes ORDER BY at DESC")?;
        let rows = stmt.query_map([], |row| {
            Ok(InboxNote {
                kind: row.get(0)?,
                title: row.get(1)?,
                body: row.get(2)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn dismiss_note(&self, kind: &str) -> Result<(), PortError> {
        self.conn()
            .execute("DELETE FROM inbox_notes WHERE kind = ?1", [kind])?;
        Ok(())
    }
}

impl From<rusqlite::Error> for PortError {
    fn from(e: rusqlite::Error) -> Self {
        failed(e)
    }
}

pub(super) fn history_entry(row: &Row) -> rusqlite::Result<HistoryEntry> {
    Ok(HistoryEntry {
        command: command(row)?,
        status: match row.get_ref(4)?.as_str()? {
            "sent" => CommandStatus::Sent,
            "failed" => CommandStatus::Failed,
            _ => CommandStatus::Pending,
        },
        saved_at: row.get(5)?,
        labels: serde_json::from_str(row.get_ref(6)?.as_str()?).unwrap_or_default(),
        warnings: serde_json::from_str(row.get_ref(7)?.as_str()?).unwrap_or_default(),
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
