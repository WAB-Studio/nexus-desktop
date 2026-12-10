//! The local database by hand (RF-42, RNF-10): its size, an export to a file the person picks, and deleting a
//! date range. `from` and `to` are Unix milliseconds, both included.

use std::sync::Arc;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use super::error::ErrorDto;
use crate::adapters::store::SqlCipherStore;
use crate::modules::meetings::manifest::write_whole;
use crate::ports::PortError;

#[tauri::command]
pub fn database_size(db: State<Arc<SqlCipherStore>>) -> Result<i64, ErrorDto> {
    Ok(db.size()?)
}

/// `false` if the person closed the save dialog.
#[tauri::command]
pub async fn export_data(
    app: AppHandle,
    db: State<'_, Arc<SqlCipherStore>>,
    from: i64,
    to: i64,
) -> Result<bool, ErrorDto> {
    let export = db.export(from, to)?;
    let (picked, chosen) = oneshot::channel();
    app.dialog()
        .file()
        .add_filter("JSON", &["json"])
        .set_file_name("nexus-export.json")
        .save_file(move |path| {
            let _ = picked.send(path);
        });
    let Some(path) = chosen.await.ok().flatten() else {
        return Ok(false);
    };
    let path = path
        .into_path()
        .map_err(|e| PortError::Failed(e.to_string()))?;
    let json = serde_json::to_vec_pretty(&export).expect("the export always serializes");
    // All or nothing: a full disk never leaves an earlier export there cut short.
    write_whole(&path, &json).map_err(|e| PortError::Failed(e.to_string()))?;
    Ok(true)
}

/// How many commands were deleted. Async, so its `VACUUM` of a large database doesn't freeze every window on
/// the main thread.
#[tauri::command]
pub async fn delete_data(
    db: State<'_, Arc<SqlCipherStore>>,
    from: i64,
    to: i64,
) -> Result<usize, ErrorDto> {
    Ok(db.delete(from, to)?)
}
