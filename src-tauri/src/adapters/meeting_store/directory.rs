//! `MeetingDirectory` over the same tables as `MeetingStore`.

use uuid::Uuid;

use super::people;
use crate::adapters::store::SqlCipherStore;
use crate::modules::meetings::directory::{DirectoryError, Person};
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
}
