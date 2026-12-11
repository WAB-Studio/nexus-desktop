//! RF-62: the person's reminders and alarms, kept in the encrypted store so they survive restarts.

use serde::Serialize;
use uuid::Uuid;

use super::PortError;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    /// The bar's command id, so a retried Enter saves it once.
    pub id: Uuid,
    /// Shown to the person as it is.
    pub text: String,
    /// Unix ms.
    pub at_ms: i64,
    /// Rings with Windows' alarm sound, in a loop, and the tray's mute doesn't silence it.
    pub alarm: bool,
    /// Set by another Claude app through Nexus's local MCP, not by the person in the bar.
    pub from_claude: bool,
}

pub trait ReminderStore: Send + Sync {
    /// Saves it unless its id is already saved (a retry): `false` then.
    fn add_reminder(&self, reminder: &Reminder) -> Result<bool, PortError>;
    /// The ones still to ring, soonest first.
    fn upcoming_reminders(&self) -> Result<Vec<Reminder>, PortError>;
    /// Moves it to `at_ms` and makes it ring again (a snooze, a new time); `false` if there is no such reminder.
    fn move_reminder(&self, id: Uuid, at_ms: i64) -> Result<bool, PortError>;
    /// It rang: no longer upcoming, but kept for its notification's Snooze.
    fn mark_rung(&self, id: Uuid) -> Result<(), PortError>;
    fn delete_reminder(&self, id: Uuid) -> Result<(), PortError>;
    /// At start: the ones an earlier run rang, whose notification buttons went with it.
    fn forget_rung(&self) -> Result<(), PortError>;
}
