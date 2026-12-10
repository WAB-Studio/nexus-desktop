//! Settings › People and Labels for the meetings (RF-33).

use std::sync::Arc;

use tauri::State;
use uuid::Uuid;

use crate::modules::meetings::directory::{DirectoryError, LabelNode, MeetingType, Person};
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

#[tauri::command]
pub async fn meeting_labels(directory: Directory<'_>) -> Result<Vec<LabelNode>, DirectoryError> {
    directory.labels()
}

/// `parent` `null`: at the top.
#[tauri::command]
pub async fn add_meeting_label(
    directory: Directory<'_>,
    parent: Option<Uuid>,
    name: String,
) -> Result<Uuid, DirectoryError> {
    directory.add_label(parent, &name)
}

#[tauri::command]
pub async fn rename_meeting_label(
    directory: Directory<'_>,
    id: Uuid,
    name: String,
) -> Result<(), DirectoryError> {
    directory.rename_label(id, &name)
}

/// Onto a label of the same name, the two merge.
#[tauri::command]
pub async fn move_meeting_label(
    directory: Directory<'_>,
    id: Uuid,
    parent: Option<Uuid>,
) -> Result<(), DirectoryError> {
    directory.move_label(id, parent)
}

#[tauri::command]
pub async fn delete_meeting_label(
    directory: Directory<'_>,
    id: Uuid,
) -> Result<(), DirectoryError> {
    directory.delete_label(id)
}

#[tauri::command]
pub async fn meeting_types(directory: Directory<'_>) -> Result<Vec<MeetingType>, DirectoryError> {
    directory.types()
}

#[tauri::command]
pub async fn add_meeting_type(
    directory: Directory<'_>,
    name: String,
) -> Result<Uuid, DirectoryError> {
    directory.add_type(&name)
}

/// Renamed to another type's name, the two merge.
#[tauri::command]
pub async fn rename_meeting_type(
    directory: Directory<'_>,
    id: Uuid,
    name: String,
) -> Result<(), DirectoryError> {
    directory.rename_type(id, &name)
}

#[tauri::command]
pub async fn delete_meeting_type(directory: Directory<'_>, id: Uuid) -> Result<(), DirectoryError> {
    directory.delete_type(id)
}

/// The meeting's types, by name; missing ones are created.
#[tauri::command]
pub async fn set_meeting_types(
    directory: Directory<'_>,
    id: Uuid,
    types: Vec<String>,
) -> Result<(), DirectoryError> {
    directory.set_meeting_types(id, &types)
}
