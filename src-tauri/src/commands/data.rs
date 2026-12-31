//! The local database by hand (RF-42, RNF-10): its size, an export to a file the person picks, and deleting a
//! date range. `from` and `to` are Unix milliseconds, both included.

use std::path::PathBuf;
use std::sync::{Arc, PoisonError};

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use super::error::ErrorDto;
use crate::adapters::store::SqlCipherStore;
use crate::modules::meetings::manifest::write_whole;
use crate::modules::meetings::runtime::{self, MeetingsState};
use crate::ports::PortError;

#[tauri::command(async)]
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
    let Some(path) = save_as(&app, "JSON", "json", "nexus-export.json").await? else {
        return Ok(false);
    };
    let json = serde_json::to_vec_pretty(&export).expect("the export always serializes");
    // All or nothing: a full disk never leaves an earlier export there cut short.
    write_whole(&path, &json).map_err(|e| PortError::Failed(e.to_string()))?;
    Ok(true)
}

/// Where the person wants the file; `None` if they closed the dialog.
pub(super) async fn save_as(
    app: &AppHandle,
    kind: &str,
    extension: &str,
    name: &str,
) -> Result<Option<PathBuf>, PortError> {
    let (picked, chosen) = oneshot::channel();
    app.dialog()
        .file()
        .add_filter(kind, &[extension])
        .set_file_name(name)
        .save_file(move |path| {
            // The command stopped waiting (its window closed): no one is left to take the file.
            let _ = picked.send(path);
        });
    let path = chosen.await.ok().flatten().map(|path| path.into_path());
    path.transpose()
        .map_err(|e| PortError::Failed(e.to_string()))
}

/// How many commands were deleted; the range's meetings and TimeLog activity go too, but a meeting that records or
/// is being processed. Async, so its `VACUUM` of a large database doesn't freeze every window on the main thread.
#[tauri::command]
pub async fn delete_data(
    app: AppHandle,
    db: State<'_, Arc<SqlCipherStore>>,
    from: i64,
    to: i64,
) -> Result<usize, ErrorDto> {
    let deleted = {
        // Held through the delete, so no meeting starts or is taken for processing in between.
        let state = app.state::<MeetingsState>();
        let mut meetings = state.lock().unwrap_or_else(PoisonError::into_inner);
        let busy = meetings.busy();
        let deleted = db.delete(from, to, &busy, |ids| meetings.mark_deleted(ids))?;
        // Only after the commit: a delete that failed leaves every folder.
        meetings.forget_deleted(&deleted.meetings);
        deleted
    };
    if !deleted.meetings.is_empty() {
        // An emit fails only while the app closes: nothing is left to tell.
        let _ = app.emit(runtime::HISTORY_CHANGED, ());
        runtime::log_refresh(&app);
    }
    // The kept views may show what was just deleted.
    db.forget_views()?;
    db.compact();
    Ok(deleted.commands)
}
