use uuid::Uuid;

use super::PortError;
use crate::modules::meetings::corrections::Correction;
use crate::modules::meetings::search::Match;
use crate::modules::meetings::sync::NoteState;

/// What Meetings' settings and search keep and read beside the meetings themselves (MT's
/// `terminology_corrections` and its FTS5 index), over the same store as `MeetingStore`.
pub trait MeetingLibrary: Send + Sync {
    /// Every correction, oldest first, meeting-scoped ones with their meeting's title.
    fn corrections(&self) -> Result<Vec<Correction>, PortError>;
    /// Adds it, or changes the one with its id. A label scope's label is made if missing.
    fn save_correction(&self, correction: &Correction) -> Result<(), PortError>;
    fn delete_correction(&self, id: Uuid) -> Result<(), PortError>;
    /// Meetings whose texts match an FTS5 `query` (`search::fts_query`), newest first.
    fn search(&self, query: &str) -> Result<Vec<Match>, PortError>;
    /// Every meeting's Nodex note state (`nodex_notes`).
    fn notes(&self) -> Result<Vec<NoteState>, PortError>;
}
