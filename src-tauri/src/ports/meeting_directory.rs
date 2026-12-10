use uuid::Uuid;

use crate::modules::meetings::directory::{DirectoryError, Person};

/// The meetings' people, labels tree and types, in Meeting Transcriber's tables (RF-33). Kept apart
/// from `MeetingStore`: Settings edits them, the recording never does.
pub trait MeetingDirectory: Send + Sync {
    /// Me first, then by name.
    fn people(&self) -> Result<Vec<Person>, DirectoryError>;
    fn add_person(&self, name: &str) -> Result<Uuid, DirectoryError>;
    fn rename_person(&self, id: Uuid, name: &str) -> Result<(), DirectoryError>;
    /// Only one person is me.
    fn set_me(&self, id: Uuid) -> Result<(), DirectoryError>;
    /// `from`'s voices and labels become `into`'s, and `from` goes.
    fn merge_people(&self, from: Uuid, into: Uuid) -> Result<(), DirectoryError>;
    /// Its voices go back to unnamed; refused for me.
    fn delete_person(&self, id: Uuid) -> Result<(), DirectoryError>;
    /// The labels set by hand, as paths; missing ones are created.
    fn set_person_labels(&self, id: Uuid, paths: &[String]) -> Result<(), DirectoryError>;
}
