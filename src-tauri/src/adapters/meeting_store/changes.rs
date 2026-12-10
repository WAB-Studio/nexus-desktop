//! `capture_source_changes`, in Meeting Transcriber's own shape (its migrations `ChannelThatStoppedFollowing` and
//! `ChannelZeroSaysHowItIsObtained`): one row per source a channel moved to mid-recording.

use rusqlite::{Connection, params};
use uuid::Uuid;

use super::{iso, key};
use crate::modules::meetings::sources::SourceChange;

/// The migration that adds the table (`store::MIGRATIONS`).
pub const SCHEMA: &str = r#"CREATE TABLE "capture_source_changes" (
    "meeting_id" TEXT NOT NULL,
    "at" TEXT NOT NULL,
    "channel" INTEGER NOT NULL,
    "device_id" TEXT NULL,
    "heard" TEXT NOT NULL,
    "mode" TEXT NULL,
    "was_hearing" TEXT NOT NULL,
    CONSTRAINT "pk_capture_source_changes" PRIMARY KEY ("meeting_id", "at", "channel"),
    CONSTRAINT "ck_capture_source_changes_channel" CHECK (channel IN (0, 1)),
    CONSTRAINT "ck_capture_source_changes_device" CHECK (channel <> 0 OR device_id IS NULL),
    CONSTRAINT "ck_capture_source_changes_mode" CHECK ((channel = 0) = (mode IS NOT NULL) AND (mode IS NULL OR mode IN ('one_program', 'whole_machine'))),
    CONSTRAINT "fk_capture_source_changes_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);"#;

pub fn add(conn: &Connection, id: Uuid, change: &SourceChange) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO capture_source_changes
            (meeting_id, at, channel, device_id, heard, mode, was_hearing)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            key(id),
            iso(change.at_ms),
            change.channel,
            change.device_id,
            change.heard,
            change.mode,
            change.was_hearing
        ],
    )?;
    Ok(())
}
