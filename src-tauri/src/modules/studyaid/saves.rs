//! The student's files (`app/shared/work-files.ts`): each edit reaches the core as it is made; the core keeps it
//! encrypted, sends the latest and tries again by itself.

use serde::{Deserialize, Serialize};
use tauri::{App, AppHandle};

use crate::adapters::studyaid::StudyAidError;

/// To every window, all of `unsaved`, when it changes.
pub const CHANGED: &str = "studyaid-unsaved-files";

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOf {
    pub exercise_id: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OpenedFile {
    /// `None`: there is no such file yet.
    pub content: Option<String>,
    /// What this text comes from, for the edits made over it; the same through the page's own saves.
    pub version: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Edit {
    #[serde(flatten)]
    pub file: FileOf,
    /// The whole file.
    pub content: String,
    /// The `version` of the text it was made over.
    pub version: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Unsent {
    Waiting,
    Retrying,
    /// The server does not take it.
    Refused,
    /// Another computer saved the file: the student chooses.
    Conflict,
}

/// An edit that is not on the server.
#[derive(Debug, Clone, Serialize)]
pub struct UnsavedFile {
    #[serde(flatten)]
    pub file: FileOf,
    pub state: Unsent,
    /// Why, with `Retrying` and `Refused`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<StudyAidError>,
}

/// Both sides of a conflict.
#[derive(Debug, Clone, Serialize)]
pub struct Conflict {
    pub mine: String,
    pub theirs: String,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Keep {
    Mine,
    Theirs,
}

/// Needs the store: what an earlier run left unsent goes on.
pub fn setup(_app: &App) {}

/// The link is back.
pub fn back(_app: &AppHandle) {}

/// What this account had unsent must not reach another's.
pub fn signed_out(_app: &AppHandle) {}

/// With what is not sent yet, else as the server has it.
pub async fn open(_app: &AppHandle, _file: FileOf) -> Result<OpenedFile, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// Answers once it is in the encrypted store.
pub fn edit(_app: &AppHandle, _edit: Edit) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// Sends an exercise's files now, all of them without one; an error when any is not on the server, a conflict included.
pub async fn flush(_app: &AppHandle, _exercise: Option<&str>) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// Of every exercise.
pub fn unsaved(_app: &AppHandle) -> Result<Vec<UnsavedFile>, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

pub async fn conflict(_app: &AppHandle, _file: FileOf) -> Result<Conflict, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// Ends a conflict and answers the file as it is now.
pub async fn resolve(
    _app: &AppHandle,
    _file: FileOf,
    _keep: Keep,
) -> Result<OpenedFile, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}
