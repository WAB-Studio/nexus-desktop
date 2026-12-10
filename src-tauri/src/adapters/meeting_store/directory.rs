//! `MeetingDirectory` over the same tables as `MeetingStore`.

use uuid::Uuid;

use super::{people, tree};
use crate::adapters::store::SqlCipherStore;
use crate::modules::meetings::directory::{DirectoryError, LabelNode, Person};
use crate::ports::meeting_directory::MeetingDirectory;

impl From<rusqlite::Error> for DirectoryError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Failed(e.to_string())
    }
}

impl MeetingDirectory for SqlCipherStore {
    fn people(&self) -> Result<Vec<Person>, DirectoryError> {
        Ok(people::list(&self.conn())?)
    }

    fn add_person(&self, name: &str) -> Result<Uuid, DirectoryError> {
        people::add(&self.conn(), name)
    }

    fn rename_person(&self, id: Uuid, name: &str) -> Result<(), DirectoryError> {
        people::rename(&self.conn(), id, name)
    }

    fn set_me(&self, id: Uuid) -> Result<(), DirectoryError> {
        Ok(people::set_me(&self.conn(), id)?)
    }

    fn merge_people(&self, from: Uuid, into: Uuid) -> Result<(), DirectoryError> {
        people::merge(&mut self.conn(), from, into)
    }

    fn delete_person(&self, id: Uuid) -> Result<(), DirectoryError> {
        people::delete(&mut self.conn(), id)
    }

    fn set_person_labels(&self, id: Uuid, paths: &[String]) -> Result<(), DirectoryError> {
        Ok(people::set_labels(&mut self.conn(), id, paths)?)
    }

    fn labels(&self) -> Result<Vec<LabelNode>, DirectoryError> {
        Ok(tree::list(&self.conn())?)
    }

    fn add_label(&self, parent: Option<Uuid>, name: &str) -> Result<Uuid, DirectoryError> {
        tree::add(&self.conn(), parent, name)
    }

    fn rename_label(&self, id: Uuid, name: &str) -> Result<(), DirectoryError> {
        tree::rename(&self.conn(), id, name)
    }

    fn move_label(&self, id: Uuid, parent: Option<Uuid>) -> Result<(), DirectoryError> {
        tree::move_to(&mut self.conn(), id, parent)
    }

    fn delete_label(&self, id: Uuid) -> Result<(), DirectoryError> {
        Ok(tree::delete(&mut self.conn(), id)?)
    }
}
