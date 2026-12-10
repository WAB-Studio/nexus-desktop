//! `MeetingStore` over the encrypted database, in Meeting Transcriber's tables (`schema.sql`). Ids are
//! stored as MT's EF Core writes them (uppercase text) and instants as its `UtcTimestamp` text, so rows
//! copied from an MT corpus read the same as Nexus's own.

mod actions;
mod changes;
mod corrections;
mod directory;
mod edit;
mod follow_ups;
mod labels;
mod library;
mod notes;
mod people;
mod read;
mod runs;
mod search;
mod tree;
mod types;
mod write;

use std::collections::BTreeMap;

use chrono::DateTime;
use uuid::Uuid;

use super::store::SqlCipherStore;
use crate::modules::meetings::follow_ups::{FollowUp, State};
use crate::modules::meetings::model::{
    ActionChange, Artifact, Detail, Extraction, ExtractionRun, Hit, Listed, NewMeeting,
    Transcription, Turn,
};
use crate::modules::meetings::sources::SourceChange;
use crate::modules::meetings::sync::{NoteSent, SentNote};
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

/// The migration that creates the tables (`store::MIGRATIONS`).
pub const SCHEMA: &str = include_str!("schema.sql");
pub use changes::SCHEMA as SOURCE_CHANGES;
pub use follow_ups::SCHEMA as FOLLOW_UPS;
pub use notes::SCHEMA as NOTE_BODIES;

/// An id as MT stores it.
fn key(id: Uuid) -> String {
    id.hyphenated().to_string().to_uppercase()
}

fn new_key() -> String {
    key(Uuid::new_v4())
}

/// MT's `UtcTimestamp` text: `2026-12-03T14:01:00.000Z`.
fn iso(ms: u64) -> String {
    DateTime::from_timestamp_millis(ms as i64)
        .unwrap_or_default()
        .format("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn now() -> String {
    iso(crate::modules::meetings::manifest::now_ms())
}

fn ms(text: &str) -> u64 {
    DateTime::parse_from_rfc3339(text).map_or(0, |t| t.timestamp_millis().max(0) as u64)
}

fn uuid(text: &str) -> Uuid {
    Uuid::parse_str(text).unwrap_or_default()
}

impl MeetingStore for SqlCipherStore {
    fn begin(&self, meeting: &NewMeeting) -> Result<(), PortError> {
        Ok(write::begin(&self.conn(), meeting)?)
    }

    fn end(&self, id: Uuid, duration_ms: u64) -> Result<(), PortError> {
        Ok(write::end(&self.conn(), id, duration_ms)?)
    }

    fn exists(&self, id: Uuid) -> Result<bool, PortError> {
        Ok(read::count(&self.conn(), "meetings", "id", id)? > 0)
    }

    fn pending(&self, id: Uuid) -> Result<bool, PortError> {
        Ok(read::pending(&self.conn(), id)?)
    }

    fn is_transcribed(&self, id: Uuid) -> Result<bool, PortError> {
        Ok(read::count(&self.conn(), "utterances", "meeting_id", id)? > 0)
    }

    fn save_transcription(&self, id: Uuid, transcription: &Transcription) -> Result<(), PortError> {
        Ok(write::transcription(&mut self.conn(), id, transcription)?)
    }

    fn turns(&self, id: Uuid) -> Result<Vec<Turn>, PortError> {
        Ok(read::turns(&self.conn(), id)?)
    }

    fn is_summarised(&self, id: Uuid) -> Result<bool, PortError> {
        Ok(read::count(&self.conn(), "summaries", "meeting_id", id)? > 0)
    }

    fn save_extraction(
        &self,
        id: Uuid,
        run: &ExtractionRun,
        extraction: &Extraction,
    ) -> Result<(), PortError> {
        Ok(write::extraction(&mut self.conn(), id, run, extraction)?)
    }

    fn list(&self) -> Result<Vec<Listed>, PortError> {
        Ok(read::list(&self.conn(), None)?)
    }

    fn detail(&self, id: Uuid) -> Result<Option<Detail>, PortError> {
        Ok(read::detail(&self.conn(), id)?)
    }

    fn label_paths(&self) -> Result<Vec<String>, PortError> {
        Ok(labels::paths(&self.conn())?.into_values().collect())
    }

    fn search(&self, query: &str) -> Result<Vec<Hit>, PortError> {
        Ok(read::search(&self.conn(), query)?)
    }

    fn rename(&self, id: Uuid, title: &str) -> Result<(), PortError> {
        Ok(edit::rename(&self.conn(), id, title)?)
    }

    fn set_labels(&self, id: Uuid, paths: &[String]) -> Result<(), PortError> {
        Ok(labels::set(&mut self.conn(), id, paths)?)
    }

    fn set_voices(&self, id: Uuid, voices: &BTreeMap<String, String>) -> Result<(), PortError> {
        Ok(edit::voices(&mut self.conn(), id, voices)?)
    }

    fn remove_audio(&self, id: Uuid) -> Result<Vec<Artifact>, PortError> {
        edit::remove_audio(&mut self.conn(), id)
    }

    fn remove_transcript(&self, id: Uuid) -> Result<Vec<Artifact>, PortError> {
        edit::remove_transcript(&mut self.conn(), id)
    }

    fn delete(&self, id: Uuid) -> Result<(), PortError> {
        Ok(edit::delete(&mut self.conn(), id)?)
    }

    fn note_sent(&self, id: Uuid, sent: &NoteSent<'_>) -> Result<(), PortError> {
        let NoteSent {
            title,
            note_id,
            body,
            error,
        } = *sent;
        let conn = self.conn();
        write::note(&conn, id, title, note_id, error)?;
        if let Some(body) = body.filter(|_| error.is_none()) {
            notes::written(&conn, id, title, body)?;
        }
        Ok(())
    }

    fn sent_note(&self, id: Uuid) -> Result<Option<SentNote>, PortError> {
        Ok(notes::sent(&self.conn(), id)?)
    }

    fn note_waits(&self, id: Uuid, waiting: bool) -> Result<(), PortError> {
        Ok(notes::wait(&self.conn(), id, waiting)?)
    }

    fn notes_waiting(&self) -> Result<Vec<Uuid>, PortError> {
        Ok(notes::waiting(&self.conn())?)
    }

    fn note_title_taken(&self, id: Uuid, title: &str) -> Result<bool, PortError> {
        Ok(notes::title_taken(&self.conn(), id, title)?)
    }

    fn archive(&self, id: Uuid, archived: bool) -> Result<(), PortError> {
        Ok(edit::archive(&self.conn(), id, archived)?)
    }

    fn show_summary(&self, id: Uuid, run: Uuid) -> Result<(), PortError> {
        runs::show(&self.conn(), id, run)
    }

    fn set_action(&self, id: Uuid, ordinal: u32, change: &ActionChange) -> Result<(), PortError> {
        actions::set(&mut self.conn(), id, ordinal, change)
    }

    fn refuse_extraction(
        &self,
        id: Uuid,
        run: &ExtractionRun,
        condition: &str,
    ) -> Result<(), PortError> {
        Ok(runs::refuse(&self.conn(), id, run, condition)?)
    }

    fn source_changed(&self, id: Uuid, change: &SourceChange) -> Result<(), PortError> {
        Ok(changes::add(&self.conn(), id, change)?)
    }

    fn propose_follow_ups(&self, id: Uuid, items: &[FollowUp]) -> Result<(), PortError> {
        Ok(follow_ups::propose(&mut self.conn(), id, items)?)
    }

    fn pending_follow_ups(&self) -> Result<Vec<FollowUp>, PortError> {
        Ok(follow_ups::pending(&self.conn())?)
    }

    fn follow_up(&self, id: Uuid) -> Result<Option<FollowUp>, PortError> {
        Ok(follow_ups::one(&self.conn(), id)?)
    }

    fn settle_follow_up(
        &self,
        id: Uuid,
        state: State,
        due_date: Option<&str>,
    ) -> Result<(), PortError> {
        Ok(follow_ups::settle(&self.conn(), id, state, due_date)?)
    }

    fn due_reminders(&self, today: &str) -> Result<Vec<FollowUp>, PortError> {
        Ok(follow_ups::due(&self.conn(), today)?)
    }
}
