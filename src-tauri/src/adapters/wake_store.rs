//! The person's "Hey Nexus" clips and verifier in the encrypted store (RF-55, RNF-06).

use rusqlite::params;

use super::store::SqlCipherStore;
use crate::ports::PortError;
use crate::ports::wake::{CAP, Counts, Label, Source, WakeExamples};

/// Migration 9.
pub const SCHEMA: &str = "CREATE TABLE wake_examples (
        id INTEGER PRIMARY KEY,
        label TEXT NOT NULL CHECK (label IN ('pos', 'neg', 'room')),
        source TEXT NOT NULL CHECK (source IN ('use', 'training', 'import')),
        created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        pcm BLOB NOT NULL
    );
    CREATE TABLE wake_verifier (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        weights BLOB NOT NULL,
        trained TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        examples INTEGER NOT NULL
    );";

impl WakeExamples for SqlCipherStore {
    fn add(&self, label: Label, source: Source, pcm: &[i16]) -> Result<(), PortError> {
        let bytes: Vec<u8> = pcm.iter().flat_map(|s| s.to_le_bytes()).collect();
        let conn = self.conn();
        conn.execute(
            "INSERT INTO wake_examples (label, source, pcm) VALUES (?1, ?2, ?3)",
            params![label.as_str(), source.as_str(), bytes],
        )?;
        conn.execute(
            "DELETE FROM wake_examples WHERE label = ?1 AND id NOT IN
             (SELECT id FROM wake_examples WHERE label = ?1 ORDER BY id DESC LIMIT ?2)",
            params![label.as_str(), CAP as i64],
        )?;
        Ok(())
    }

    fn all(&self) -> Result<Vec<(Label, Vec<i16>)>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT label, pcm FROM wake_examples ORDER BY id")?;
        let rows = stmt.query_map([], |row| {
            let label = match row.get::<_, String>(0)?.as_str() {
                "pos" => Label::Pos,
                "neg" => Label::Neg,
                _ => Label::Room,
            };
            let bytes: Vec<u8> = row.get(1)?;
            let pcm = bytes
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&b| i16::from_le_bytes(b))
                .collect();
            Ok((label, pcm))
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn counts(&self, sources: &[Source]) -> Result<Counts, PortError> {
        let conn = self.conn();
        let mut stmt = conn
            .prepare("SELECT label, source, COUNT(*) FROM wake_examples GROUP BY label, source")?;
        let mut counts = Counts::default();
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (label, source, n) = row?;
            if !sources.iter().any(|s| s.as_str() == source) {
                continue;
            }
            let slot = match label.as_str() {
                "pos" => &mut counts.pos,
                "neg" => &mut counts.neg,
                _ => &mut counts.room,
            };
            *slot += n as usize;
        }
        Ok(counts)
    }

    fn verifier(&self) -> Result<Option<Vec<u8>>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT weights FROM wake_verifier WHERE id = 1")?;
        let mut rows = stmt.query([])?;
        Ok(match rows.next()? {
            Some(row) => Some(row.get(0)?),
            None => None,
        })
    }

    fn save_verifier(&self, weights: &[u8], examples: usize) -> Result<(), PortError> {
        self.conn().execute(
            "INSERT OR REPLACE INTO wake_verifier (id, weights, examples) VALUES (1, ?1, ?2)",
            params![weights, examples as i64],
        )?;
        Ok(())
    }

    fn forget(&self) -> Result<(), PortError> {
        self.conn()
            .execute_batch("DELETE FROM wake_examples; DELETE FROM wake_verifier;")?;
        Ok(())
    }
}
