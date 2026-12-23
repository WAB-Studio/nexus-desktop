//! The student's files and active time, for studyAid's view (RF-34).

use tauri::AppHandle;

use crate::adapters::studyaid::StudyAidError;
use crate::modules::studyaid::saves::{
    self, Conflict, Edit, FileOf, Keep, OpenedFile, UnsavedFile,
};
use crate::modules::studyaid::time;

#[tauri::command]
pub async fn studyaid_open_file(app: AppHandle, file: FileOf) -> Result<OpenedFile, StudyAidError> {
    saves::open(&app, file).await
}

#[tauri::command(async)]
pub fn studyaid_edit_file(app: AppHandle, edit: Edit) -> Result<(), StudyAidError> {
    saves::edit(&app, edit)
}

/// Its files, all of them, then what seconds get there: those left are kept and are no reason to stop the student.
#[tauri::command]
pub async fn studyaid_flush_work(app: AppHandle, exercise_id: String) -> Result<(), StudyAidError> {
    saves::flush(&app, Some(&exercise_id)).await?;
    time::flush(&app, &exercise_id).await;
    Ok(())
}

#[tauri::command(async)]
pub fn studyaid_unsaved_files(app: AppHandle) -> Result<Vec<UnsavedFile>, StudyAidError> {
    saves::unsaved(&app)
}

#[tauri::command(async)]
pub fn studyaid_file_conflict(app: AppHandle, file: FileOf) -> Result<Conflict, StudyAidError> {
    saves::conflict(&app, &file)
}

#[tauri::command]
pub async fn studyaid_resolve_file(
    app: AppHandle,
    file: FileOf,
    keep: Keep,
) -> Result<OpenedFile, StudyAidError> {
    saves::resolve(&app, file, keep).await
}

#[tauri::command(async)]
pub fn studyaid_active(
    app: AppHandle,
    exercise_id: String,
    recorded: u64,
) -> Result<(), StudyAidError> {
    time::active(&app, &exercise_id, recorded)
}

#[tauri::command(async)]
pub fn studyaid_away(app: AppHandle, exercise_id: String) -> Result<(), StudyAidError> {
    time::away(&app, &exercise_id)
}
