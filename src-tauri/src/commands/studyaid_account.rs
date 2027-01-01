//! The student's own data in studyAid (RF-34): a copy of all of it, their postcard, and its deletion.

use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tauri::{AppHandle, State};

use super::data::save_as;
use super::error::ErrorDto;
use crate::adapters::studyaid::{Backend, StudyAidError, export};
use crate::modules::meetings::manifest::write_whole;
use crate::modules::studyaid::runtime;
use crate::ports::PortError;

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

/// `png`: the image the page drew, in base64. `false` if the student closed the save dialog.
#[tauri::command]
pub async fn studyaid_save_postcard(app: AppHandle, png: String) -> Result<bool, ErrorDto> {
    let png = STANDARD
        .decode(png)
        .map_err(|e| PortError::Failed(e.to_string()))?;
    let Some(path) = save_as(&app, "PNG", "png", "studyaid.png").await? else {
        return Ok(false);
    };
    write_whole(&path, &png).map_err(|e| PortError::Failed(e.to_string()))?;
    Ok(true)
}

/// `confirm`: what the server asks them to write.
#[tauri::command]
pub async fn studyaid_delete_data(app: AppHandle, confirm: String) -> Result<(), StudyAidError> {
    runtime::delete_data(&app, confirm).await
}
