//! The student's own data in studyAid (RF-34): a copy of all of it, and its deletion.

use std::sync::Arc;

use tauri::{AppHandle, State};

use super::data::save_as;
use crate::adapters::studyaid::{Backend, StudyAidError, export};
use crate::modules::studyaid::runtime;

/// `false` if the student closed the save dialog.
#[tauri::command]
pub async fn studyaid_export(
    app: AppHandle,
    backend: State<'_, Arc<Backend>>,
) -> Result<bool, StudyAidError> {
    let path = save_as(&app, "tar.gz", "gz", "studyaid.tar.gz").await;
    let Some(path) = path.map_err(|_| StudyAidError::Failed)? else {
        return Ok(false);
    };
    export::save(&backend, &path).await?;
    Ok(true)
}

/// `confirm`: what the server asks them to write.
#[tauri::command]
pub async fn studyaid_delete_data(app: AppHandle, confirm: String) -> Result<(), StudyAidError> {
    runtime::delete_data(&app, confirm).await
}
