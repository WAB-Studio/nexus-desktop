//! `MeetingLibrary` over the same encrypted database as `MeetingStore`.

use uuid::Uuid;

use super::corrections;
use crate::adapters::store::SqlCipherStore;
use crate::modules::meetings::corrections::Correction;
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
}
