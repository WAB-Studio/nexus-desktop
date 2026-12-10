//! Settings › People and Labels for the meetings (RF-33).

use std::sync::Arc;

use tauri::State;
use uuid::Uuid;

use crate::modules::meetings::directory::{DirectoryError, Person};
use crate::ports::meeting_directory::MeetingDirectory;

type Directory<'a> = State<'a, Arc<dyn MeetingDirectory>>;

#[tauri::command]
pub async fn meeting_people(directory: Directory<'_>) -> Result<Vec<Person>, DirectoryError> {
    directory.people()
}

#[tauri::command]
pub async fn add_meeting_person(
    directory: Directory<'_>,
    name: String,
) -> Result<Uuid, DirectoryError> {
    directory.add_person(&name)
}

#[tauri::command]
pub async fn rename_meeting_person(
    directory: Directory<'_>,
    id: Uuid,
    name: String,
) -> Result<(), DirectoryError> {
    directory.rename_person(id, &name)
}

#[tauri::command]
pub async fn set_meeting_me(directory: Directory<'_>, id: Uuid) -> Result<(), DirectoryError> {
    directory.set_me(id)
}

#[tauri::command]
pub async fn merge_meeting_people(
    directory: Directory<'_>,
    from: Uuid,
    into: Uuid,
) -> Result<(), DirectoryError> {
    directory.merge_people(from, into)
}

#[tauri::command]
pub async fn delete_meeting_person(
    directory: Directory<'_>,
    id: Uuid,
) -> Result<(), DirectoryError> {
    directory.delete_person(id)
}

/// Label paths set by hand (`project/subproject`).
#[tauri::command]
pub async fn set_meeting_person_labels(
    directory: Directory<'_>,
    id: Uuid,
    labels: Vec<String>,
) -> Result<(), DirectoryError> {
    directory.set_person_labels(id, &labels)
}
