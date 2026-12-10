//! `MeetingLibrary` over the same encrypted database as `MeetingStore`.

use uuid::Uuid;

use super::{corrections, notes, search};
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
