use std::collections::BTreeMap;

use uuid::Uuid;

use super::PortError;
use crate::modules::meetings::follow_ups::{FollowUp, State};
use crate::modules::meetings::model::{
    ActionChange, Artifact, Detail, Extraction, ExtractionRun, Hit, Listed, NewMeeting,
    Transcription, Turn,
};
use crate::modules::meetings::sources::SourceChange;
use crate::modules::meetings::sync::{NoteSent, SentNote};

/// The meetings, in Meeting Transcriber's tables (RF-28 to RF-33). Synchronous: SQLite calls are
/// short, and the meetings service holds its state under a plain mutex.
pub trait MeetingStore: Send + Sync {
    /// A recording started: its `meetings` row.
    fn begin(&self, meeting: &NewMeeting) -> Result<(), PortError>;
    /// A recording ended (or was kept after a cut).
    fn end(&self, id: Uuid, duration_ms: u64) -> Result<(), PortError>;
    fn exists(&self, id: Uuid) -> Result<bool, PortError>;
    /// Still to process: not summarised, and its transcript not deleted on purpose.
    fn pending(&self, id: Uuid) -> Result<bool, PortError>;

    fn is_transcribed(&self, id: Uuid) -> Result<bool, PortError>;
    fn save_transcription(&self, id: Uuid, transcription: &Transcription) -> Result<(), PortError>;
    fn turns(&self, id: Uuid) -> Result<Vec<Turn>, PortError>;

    fn is_summarised(&self, id: Uuid) -> Result<bool, PortError>;
    /// A new extraction run with its summary and items; it becomes the one shown. Sets the title (when the
    /// meeting has none yet) and adds its labels.
    fn save_extraction(
        &self,
        id: Uuid,
        run: &ExtractionRun,
        extraction: &Extraction,
    ) -> Result<(), PortError>;

    /// Newest first, deleted ones left out.
    fn list(&self) -> Result<Vec<Listed>, PortError>;
    fn detail(&self, id: Uuid) -> Result<Option<Detail>, PortError>;
    /// Every label as a path (`techsed/corresur`), for the summary to reuse.
    fn label_paths(&self) -> Result<Vec<String>, PortError>;
    /// Turns that match `query` (FTS5), per meeting.
    fn search(&self, query: &str) -> Result<Vec<Hit>, PortError>;

    fn rename(&self, id: Uuid, title: &str) -> Result<(), PortError>;
    /// The meeting's labels, as paths; missing labels are created.
    fn set_labels(&self, id: Uuid, paths: &[String]) -> Result<(), PortError>;
    /// Voice label → person name; a name not among `people` becomes a person.
    fn set_voices(&self, id: Uuid, voices: &BTreeMap<String, String>) -> Result<(), PortError>;
    /// Marks the audio gone and drops its `artifacts` rows; returns them, for the files to go too.
    fn remove_audio(&self, id: Uuid) -> Result<Vec<Artifact>, PortError>;
    /// Drops the transcript and everything made from it (as MT does); returns its artifacts.
    fn remove_transcript(&self, id: Uuid) -> Result<Vec<Artifact>, PortError>;
    /// The meeting's rows, all of them.
    fn delete(&self, id: Uuid) -> Result<(), PortError>;
    /// RF-32: the Nodex note's state (`nodex_notes`), and what Nodex now has when it took it.
    fn note_sent(&self, id: Uuid, sent: &NoteSent<'_>) -> Result<(), PortError>;
    /// The note Nodex has: its title, its Nodex id and, when kept, its body.
    fn sent_note(&self, id: Uuid) -> Result<Option<SentNote>, PortError>;
    /// R4-02: the note's edit waits for Nodex to answer, or no longer does.
    fn note_waits(&self, id: Uuid, waiting: bool) -> Result<(), PortError>;
    /// The meetings whose note waits for Nodex.
    fn notes_waiting(&self) -> Result<Vec<Uuid>, PortError>;
    /// Another meeting's note has this title (R4-10).
    fn note_title_taken(&self, id: Uuid, title: &str) -> Result<bool, PortError>;

    // The meeting detail (archive, summaries, action items).
    /// Archived meetings stay in `list`, marked, for the list to hide.
    fn archive(&self, id: Uuid, archived: bool) -> Result<(), PortError>;
    /// Shows an earlier summary (MT's "Summaries"); a newer one, made later, is shown over it.
    fn show_summary(&self, id: Uuid, run: Uuid) -> Result<(), PortError>;
    /// An action item of the summary shown: its state, owner and due date.
    fn set_action(&self, id: Uuid, ordinal: u32, change: &ActionChange) -> Result<(), PortError>;
    /// A summary refused, with MT's condition: kept as an unaccepted run, for the detail to say why.
    fn refuse_extraction(
        &self,
        id: Uuid,
        run: &ExtractionRun,
        condition: &str,
    ) -> Result<(), PortError>;

    // Recording.
    /// A channel moved to another source mid-recording (`capture_source_changes`).
    fn source_changed(&self, id: Uuid, change: &SourceChange) -> Result<(), PortError>;

    // RF-45: the Inbox cards made from the user's action items.
    /// Kept only the first time a meeting proposes: never again for it, whatever a later summary says.
    fn propose_follow_ups(&self, id: Uuid, items: &[FollowUp]) -> Result<(), PortError>;
    fn pending_follow_ups(&self) -> Result<Vec<FollowUp>, PortError>;
    fn follow_up(&self, id: Uuid) -> Result<Option<FollowUp>, PortError>;
    /// `due_date`: a reminder's date as the person set it; `None` keeps it.
    fn settle_follow_up(
        &self,
        id: Uuid,
        state: State,
        due_date: Option<&str>,
    ) -> Result<(), PortError>;
    /// Accepted reminders due on or before `today` (`YYYY-MM-DD`).
    fn due_reminders(&self, today: &str) -> Result<Vec<FollowUp>, PortError>;
}
