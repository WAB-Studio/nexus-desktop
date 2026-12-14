//! Meetings settings › Storage, as Meeting Transcriber's: where the meetings are, their size, an export
//! to a folder the person picks, and freeing space by deleting old recordings' audio.

use std::sync::Arc;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

use crate::modules::meetings::export::{self, Kinds};
use crate::modules::meetings::runtime::Root;
use crate::modules::meetings::service::MeetingError;
use crate::modules::meetings::storage::{self, Freed, Usage};
use crate::ports::PortError;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;

#[tauri::command]
pub async fn meetings_storage(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    root: State<'_, Root>,
) -> Result<Usage, MeetingError> {
    storage::usage(meetings.inner().as_ref(), &root.0)
}

#[tauri::command(async)]
pub fn open_meetings_folder(app: AppHandle, root: State<'_, Root>) -> Result<(), PortError> {
    std::fs::create_dir_all(&root.0).map_err(|e| PortError::Failed(e.to_string()))?;
    app.opener()
        .open_path(root.0.to_string_lossy(), None::<&str>)
        .map_err(|e| PortError::Failed(e.to_string()))
}

/// Into a folder the person picks; `None` if the dialog was closed, else the export's folder.
#[tauri::command]
pub async fn export_meetings(
    app: AppHandle,
    meetings: State<'_, Arc<dyn MeetingStore>>,
    library: State<'_, Arc<dyn MeetingLibrary>>,
    root: State<'_, Root>,
    kinds: Kinds,
) -> Result<Option<String>, MeetingError> {
    let (picked, chosen) = oneshot::channel();
    app.dialog().file().pick_folder(move |path| {
        // The command stopped waiting (its window closed): no one is left to take the folder.
        let _ = picked.send(path);
    });
    let Some(into) = chosen.await.ok().flatten() else {
        return Ok(None);
    };
    let into = into
        .into_path()
        .map_err(|e| PortError::Failed(e.to_string()))?;
    let all = library.corrections()?;
    let (done, _) = export::write(meetings.inner().as_ref(), &all, &root.0, &into, kinds)?;
    Ok(Some(done.display().to_string()))
}

/// The audio of transcribed meetings older than `days`; `dry_run` only says what it would free.
#[tauri::command]
pub async fn free_meetings_audio(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    root: State<'_, Root>,
    days: u64,
    dry_run: bool,
) -> Result<Freed, MeetingError> {
    storage::free_audio(meetings.inner().as_ref(), &root.0, days, dry_run)
}
