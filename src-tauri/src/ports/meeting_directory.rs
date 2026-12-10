use uuid::Uuid;

use crate::modules::meetings::directory::{DirectoryError, LabelNode, MeetingType, Person};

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

    /// Parents before their children, with their counts.
    fn labels(&self) -> Result<Vec<LabelNode>, DirectoryError>;
    /// `parent` `None`: at the top.
    fn add_label(&self, parent: Option<Uuid>, name: &str) -> Result<Uuid, DirectoryError>;
    fn rename_label(&self, id: Uuid, name: &str) -> Result<(), DirectoryError>;
    /// With what is inside it; into a place that holds a label of the same name, the two merge.
    fn move_label(&self, id: Uuid, parent: Option<Uuid>) -> Result<(), DirectoryError>;
    /// With what is inside it; the meetings stay.
    fn delete_label(&self, id: Uuid) -> Result<(), DirectoryError>;

    /// By name, with how many meetings have each.
    fn types(&self) -> Result<Vec<MeetingType>, DirectoryError>;
    fn add_type(&self, name: &str) -> Result<Uuid, DirectoryError>;
    /// Renamed to another type's name, the two merge.
    fn rename_type(&self, id: Uuid, name: &str) -> Result<(), DirectoryError>;
    fn delete_type(&self, id: Uuid) -> Result<(), DirectoryError>;
    /// The meeting's types become exactly `names`; missing ones are created.
    fn set_meeting_types(&self, meeting: Uuid, names: &[String]) -> Result<(), DirectoryError>;
}
