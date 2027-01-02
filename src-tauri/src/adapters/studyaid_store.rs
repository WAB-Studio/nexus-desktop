//! studyAid's side of the store (RF-34, RF-35): the student's edits, active seconds and what they say until the server has
//! them, each under the account it is of.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension, params};

use super::store::SqlCipherStore;
use crate::ports::PortError;

/// A migration of the store. `studyaid_texts` is apart so that an edit of a large file writes only its row in
/// `studyaid_files`.
pub const SCHEMA: &str = "CREATE TABLE studyaid_files (
    account TEXT NOT NULL,
    exercise TEXT NOT NULL,
    path TEXT NOT NULL,
    opened TEXT,
    head TEXT,
    sent TEXT NOT NULL,
    unsent INTEGER NOT NULL,
    cut_from INTEGER NOT NULL,
    cut_to INTEGER NOT NULL,
    middle TEXT NOT NULL,
    PRIMARY KEY (account, exercise, path)
);
CREATE TABLE studyaid_texts (
    account TEXT NOT NULL,
    exercise TEXT NOT NULL,
    path TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (account, exercise, path)
);
CREATE TABLE studyaid_time (
    account TEXT NOT NULL,
    exercise TEXT NOT NULL,
    millis INTEGER NOT NULL,
    sending INTEGER NOT NULL,
    recorded INTEGER NOT NULL,
    PRIMARY KEY (account, exercise)
);";

/// A migration of the store: what was said and is not where it goes, and its blocks that the server does not have.
pub const RECORDINGS: &str = "CREATE TABLE studyaid_recordings (
    account TEXT NOT NULL,
    id TEXT NOT NULL,
    about TEXT NOT NULL,
    PRIMARY KEY (account, id)
);
CREATE TABLE studyaid_blocks (
    account TEXT NOT NULL,
    recording TEXT NOT NULL,
    block INTEGER NOT NULL,
    wav BLOB NOT NULL,
    PRIMARY KEY (account, recording, block)
);";

/// Whose work a test run's is (RNF-07): forgotten with the run.
pub const TEST_ACCOUNT: &str = "test run";

/// What makes a text of another: the bytes from `start` to `end` give way to `middle`.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Change {
    pub start: usize,
    pub end: usize,
    pub middle: String,
}

impl Change {
    pub fn between(old: &str, new: &str) -> Self {
        let same = |(a, b): &(u8, u8)| a == b;
        let mut start = old.bytes().zip(new.bytes()).take_while(same).count();
        while !old.is_char_boundary(start) || !new.is_char_boundary(start) {
            start -= 1;
        }
        let (old_rest, new_rest) = (&old[start..], &new[start..]);
        let ends = old_rest.bytes().rev().zip(new_rest.bytes().rev());
        let mut tail = ends.take_while(same).count();
        while !old.is_char_boundary(old.len() - tail) || !new.is_char_boundary(new.len() - tail) {
            tail -= 1;
        }
        Self {
            start,
            end: old.len() - tail,
            middle: new[start..new.len() - tail].into(),
        }
    }

    /// `None`: it is not of this text.
    pub fn apply(&self, old: &str) -> Option<String> {
        let (before, after) = (old.get(..self.start)?, old.get(self.end..)?);
        Some([before, &self.middle, after].concat())
    }
}

/// A file with an edit, or that had one: its text is `change` over the whole one kept apart.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct KeptFile {
    pub exercise: String,
    pub path: String,
    /// The version the page's text comes from, and the server's that goes with it now.
    pub opened: Option<String>,
    pub head: Option<String>,
    /// Hashes of the texts that may have reached the server with no answer.
    pub sent: Vec<String>,
    pub unsent: bool,
    pub change: Change,
}

/// An exercise's active time.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct KeptTime {
    /// Not known to be on the server.
    pub millis: u64,
    /// Seconds of them whose request has no answer yet.
    pub sending: u64,
    /// Seconds the server has.
    pub recorded: u64,
}

impl SqlCipherStore {
    /// Each with its whole text. What was already sent, of any account, is forgotten.
    pub fn unsent_files(&self, account: &str) -> Result<Vec<(KeptFile, String)>, PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM studyaid_files WHERE NOT unsent;
             DELETE FROM studyaid_texts WHERE (account, exercise, path) NOT IN
                 (SELECT account, exercise, path FROM studyaid_files);",
        )?;
        tx.commit()?;
        let mut stmt = conn.prepare(
            "SELECT exercise, path, opened, head, sent, cut_from, cut_to, middle, text
             FROM studyaid_files JOIN studyaid_texts USING (account, exercise, path) WHERE account = ?1",
        )?;
        let rows = stmt.query_map([account], |row| {
            let kept = KeptFile {
                exercise: row.get(0)?,
                path: row.get(1)?,
                opened: row.get(2)?,
                head: row.get(3)?,
                sent: serde_json::from_str(row.get_ref(4)?.as_str()?).unwrap_or_default(),
                unsent: true,
                change: Change {
                    start: row.get::<_, i64>(5)? as usize,
                    end: row.get::<_, i64>(6)? as usize,
                    middle: row.get(7)?,
                },
            };
            Ok((kept, row.get(8)?))
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// `whole`: the text its change is over, when it is another than the one kept.
    pub fn keep_file(
        &self,
        account: &str,
        file: &KeptFile,
        whole: Option<&str>,
    ) -> Result<(), PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        if let Some(text) = whole {
            tx.execute(
                "INSERT INTO studyaid_texts (account, exercise, path, text) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT DO UPDATE SET text = excluded.text",
                params![account, file.exercise, file.path, text],
            )?;
        }
        tx.execute(
            "INSERT OR REPLACE INTO studyaid_files
                 (account, exercise, path, opened, head, sent, unsent, cut_from, cut_to, middle)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                account,
                file.exercise,
                file.path,
                file.opened,
                file.head,
                serde_json::json!(file.sent).to_string(),
                file.unsent,
                file.change.start as i64,
                file.change.end as i64,
                file.change.middle
            ],
        )?;
        Ok(tx.commit()?)
    }

    pub fn forget_file(&self, account: &str, exercise: &str, path: &str) -> Result<(), PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        for table in ["studyaid_files", "studyaid_texts"] {
            let sql =
                format!("DELETE FROM {table} WHERE account = ?1 AND exercise = ?2 AND path = ?3");
            tx.execute(&sql, [account, exercise, path])?;
        }
        Ok(tx.commit()?)
    }

    /// By exercise.
    pub fn kept_time(&self, account: &str) -> Result<BTreeMap<String, KeptTime>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT exercise, millis, sending, recorded FROM studyaid_time WHERE account = ?1",
        )?;
        let rows = stmt.query_map([account], |row| {
            let number = |at| Ok::<_, rusqlite::Error>(row.get::<_, i64>(at)? as u64);
            let time = KeptTime {
                millis: number(1)?,
                sending: number(2)?,
                recorded: number(3)?,
            };
            Ok((row.get(0)?, time))
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn keep_time(
        &self,
        account: &str,
        exercise: &str,
        time: KeptTime,
    ) -> Result<(), PortError> {
        let conn = self.conn();
        if time.millis == 0 {
            let sql = "DELETE FROM studyaid_time WHERE account = ?1 AND exercise = ?2";
            conn.execute(sql, [account, exercise])?;
        } else {
            conn.execute(
                "INSERT OR REPLACE INTO studyaid_time (account, exercise, millis, sending, recorded)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    account,
                    exercise,
                    time.millis as i64,
                    time.sending as i64,
                    time.recorded as i64
                ],
            )?;
        }
        Ok(())
    }

    /// What each one is, the oldest first.
    pub fn recordings(&self, account: &str) -> Result<Vec<String>, PortError> {
        let conn = self.conn();
        let mut stmt =
            conn.prepare("SELECT about FROM studyaid_recordings WHERE account = ?1 ORDER BY id")?;
        let rows = stmt.query_map([account], |row| row.get(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// `last`: its last block, in the place of what there was of it.
    pub fn keep_recording(
        &self,
        account: &str,
        id: &str,
        about: &str,
        last: Option<(u32, &[u8])>,
    ) -> Result<(), PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO studyaid_recordings (account, id, about) VALUES (?1, ?2, ?3)",
            [account, id, about],
        )?;
        if let Some((block, wav)) = last {
            tx.execute(
                "INSERT OR REPLACE INTO studyaid_blocks (account, recording, block, wav)
                 VALUES (?1, ?2, ?3, ?4)",
                params![account, id, block, wav],
            )?;
        }
        Ok(tx.commit()?)
    }

    pub fn block(&self, account: &str, id: &str, block: u32) -> Result<Option<Vec<u8>>, PortError> {
        let conn = self.conn();
        let wav = conn.query_row(
            "SELECT wav FROM studyaid_blocks WHERE account = ?1 AND recording = ?2 AND block = ?3",
            params![account, id, block],
            |row| row.get(0),
        );
        Ok(wav.optional()?)
    }

    /// The server has it.
    pub fn forget_block(&self, account: &str, id: &str, block: u32) -> Result<(), PortError> {
        self.conn().execute(
            "DELETE FROM studyaid_blocks WHERE account = ?1 AND recording = ?2 AND block = ?3",
            params![account, id, block],
        )?;
        Ok(())
    }

    pub fn forget_recording(&self, account: &str, id: &str) -> Result<(), PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        for (table, its) in [
            ("studyaid_recordings", "id"),
            ("studyaid_blocks", "recording"),
        ] {
            let sql = format!("DELETE FROM {table} WHERE account = ?1 AND {its} = ?2");
            tx.execute(&sql, [account, id])?;
        }
        Ok(tx.commit()?)
    }

    /// All that waits of an account.
    pub fn forget_work(&self, account: &str) -> Result<(), PortError> {
        Ok(forget(&self.conn(), account)?)
    }
}

/// What a test run left.
pub(super) fn forget_test(conn: &Connection) -> rusqlite::Result<()> {
    forget(conn, TEST_ACCOUNT)
}

fn forget(conn: &Connection, account: &str) -> rusqlite::Result<()> {
    for table in [
        "studyaid_files",
        "studyaid_texts",
        "studyaid_time",
        "studyaid_recordings",
        "studyaid_blocks",
    ] {
        let sql = format!("DELETE FROM {table} WHERE account = ?1");
        conn.execute(&sql, [account])?;
    }
    Ok(())
}
