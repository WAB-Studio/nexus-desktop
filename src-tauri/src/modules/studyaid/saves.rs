//! The student's files (`app/shared/work-files.ts`): each edit reaches the core as it is made; the core keeps it
//! encrypted, sends the latest and tries again by itself.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{App, AppHandle, Emitter, Manager};
use tokio::sync::mpsc;

use super::unsent::Saves;
use super::{runtime, time};
use crate::adapters::session::Session;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::{Backend, StudyAidError};
use crate::adapters::studyaid_store::TEST_ACCOUNT;
use crate::ports::PortError;

/// To every window, all of `unsaved`, when it changes.
pub const CHANGED: &str = "studyaid-unsaved-files";

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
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
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UnsavedFile {
    #[serde(flatten)]
    pub file: FileOf,
    pub state: Unsent,
    /// Why, with `Retrying` and `Refused`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<StudyAidError>,
}

/// Both sides of a conflict.
#[derive(Debug, Clone, PartialEq, Serialize)]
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
pub fn setup(app: &App) {
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let (tell, mut told) = mpsc::unbounded_channel();
    let handle = app.handle().clone();
    let saves = Arc::new(Saves::new(store, backend, move || account(&handle), tell));
    app.manage(saves.clone());
    tauri::async_runtime::spawn(saves.run());
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        while let Some(files) = told.recv().await {
            if let Err(e) = handle.emit(CHANGED, &files) {
                log::warn!("studyAid's unsent files not told to the window: {e}");
            }
        }
    });
    let mut server = runtime::watch(app.handle());
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        while server.changed().await.is_ok() {
            back(&handle);
        }
    });
}

/// Whose work goes to the server now; `None` while there is no server to send it to.
pub fn account(app: &AppHandle) -> Option<String> {
    if !runtime::ready(app) {
        return None;
    }
    let session = app.state::<Session>();
    match session.mcp.fake_key() {
        Some(_) => Some(TEST_ACCOUNT.into()),
        None => session.supabase.person(),
    }
}

fn saves(app: &AppHandle) -> Result<Arc<Saves>, StudyAidError> {
    let saves = app.try_state::<Arc<Saves>>();
    Ok(saves.ok_or(StudyAidError::Failed)?.inner().clone())
}

/// The link is back.
pub fn back(app: &AppHandle) {
    if let Ok(saves) = saves(app) {
        saves.back();
    }
    time::back(app);
}

/// What this account had unsent stays in the store for it, and is neither sent nor shown until it is back.
pub fn signed_out(app: &AppHandle) {
    back(app);
}

/// What this account had unsent goes, its active time too.
pub fn forget(app: &AppHandle, account: &str) -> Result<(), PortError> {
    if let Some(saves) = app.try_state::<Arc<Saves>>() {
        saves.forget(account)?;
    }
    time::forget(app, account)
}

/// With what is not sent yet, else as the server has it.
pub async fn open(app: &AppHandle, file: FileOf) -> Result<OpenedFile, StudyAidError> {
    saves(app)?.open(file).await
}

/// Answers once it is in the encrypted store.
pub fn edit(app: &AppHandle, edit: Edit) -> Result<(), StudyAidError> {
    saves(app)?.edit(edit)
}

/// Sends an exercise's files now, all of them without one; an error when any is not on the server, a conflict included.
pub async fn flush(app: &AppHandle, exercise: Option<&str>) -> Result<(), StudyAidError> {
    if exercise.is_none() {
        // Nexus is about to end: what was counted is kept too.
        time::page_gone(app);
    }
    saves(app)?.flush(exercise).await
}

/// Of every exercise.
pub fn unsaved(app: &AppHandle) -> Result<Vec<UnsavedFile>, StudyAidError> {
    saves(app)?.unsaved()
}

pub fn conflict(app: &AppHandle, file: &FileOf) -> Result<Conflict, StudyAidError> {
    saves(app)?.conflict(file)
}

/// Ends a conflict and answers the file as it is now. `Theirs` of one the server refused discards it: it answers no file.
pub async fn resolve(
    app: &AppHandle,
    file: FileOf,
    keep: Keep,
) -> Result<OpenedFile, StudyAidError> {
    saves(app)?.resolve(file, keep).await
}
