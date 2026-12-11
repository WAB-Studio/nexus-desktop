//! `MeetingLibrary` over the same encrypted database as `MeetingStore`.

use rusqlite::params;
use uuid::Uuid;

use super::{corrections, edit, notes, search};
use crate::adapters::store::SqlCipherStore;
use crate::modules::meetings::corrections::Correction;
use crate::modules::meetings::search::Match;
use crate::modules::meetings::sync::NoteState;
use crate::ports::PortError;
use crate::ports::meeting_library::MeetingLibrary;

impl MeetingLibrary for SqlCipherStore {
    fn corrections(&self) -> Result<Vec<Correction>, PortError> {
        Ok(corrections::all(&self.conn())?)
    }

    fn save_correction(&self, correction: &Correction) -> Result<(), PortError> {
        Ok(corrections::save(&self.conn(), correction)?)
    }

    fn delete_correction(&self, id: Uuid) -> Result<(), PortError> {
        Ok(corrections::delete(&self.conn(), id)?)
    }

    fn search(&self, query: &str) -> Result<Vec<Match>, PortError> {
        Ok(search::search(&self.conn(), query)?)
    }

    fn notes(&self) -> Result<Vec<NoteState>, PortError> {
        Ok(notes::all(&self.conn())?)
    }
}

impl SqlCipherStore {
    /// RNF-07: deletes every meeting a test run recorded, and those an older version recorded before runs were
    /// marked, found by a line only the fake Deepgram says (`fake_line`). Returns how many went.
    pub fn forget_test_meetings(&self, fake_line: &str) -> Result<usize, PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let ids: Vec<String> = tx
            .prepare(
                "SELECT id FROM test_meetings
                 UNION SELECT upper(meeting_id) FROM utterances WHERE text = ?1",
            )?
            .query_map(params![fake_line], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        for id in &ids {
            if let Ok(id) = Uuid::parse_str(id) {
                edit::delete_rows(&tx, id)?;
            }
        }
        tx.execute("DELETE FROM test_meetings", [])?;
        tx.commit()?;
        Ok(ids.len())
    }
}
