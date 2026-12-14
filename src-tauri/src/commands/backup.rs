//! RF-66: Settings' backup to the person's Google Drive. Every change answers the new `BackupStatus` and tells it
//! through `backup-changed`.

use tauri::AppHandle;

use crate::modules::backup::BackupError;
use crate::modules::backup::job;
use crate::modules::backup::runtime::{self, Activation, BackupCopy, BackupStatus};

#[tauri::command(async)]
pub fn backup_status(app: AppHandle) -> BackupStatus {
    runtime::status(&app)
}

/// Google's consent in the browser (the fake Drive in a test run, without one); answers once the person is back.
#[tauri::command]
pub async fn backup_connect(app: AppHandle) -> Result<BackupStatus, BackupError> {
    let open = |url: &str| {
        if let Err(e) = tauri_plugin_opener::open_url(url, None::<&str>) {
            log::warn!("backup: could not open the browser: {e}");
        }
    };
    runtime::drive(&app)
        .connect(&open)
        .await
        .inspect_err(|e| log::warn!("backup: connect failed: {e}"))?;
    runtime::changed(&app);
    runtime::run_now(&app);
    Ok(runtime::status(&app))
}

/// Turn on and "Change phrase": a new phrase, used only once `backup_confirm` matches it.
#[tauri::command(async)]
pub fn backup_activate(app: AppHandle) -> Result<Activation, BackupError> {
    log::info!("backup: a new phrase asked for");
    runtime::activate(&app)
}

/// The words at the positions `backup_activate` gave, in that order; `wrong_words` if they don't match.
#[tauri::command(async)]
pub fn backup_confirm(app: AppHandle, words: Vec<String>) -> Result<BackupStatus, BackupError> {
    runtime::confirm(&app, &words)
        .inspect_err(|e| log::info!("backup: phrase not confirmed: {}", e.code()))?;
    log::info!("backup: phrase confirmed, backup on");
    runtime::changed(&app);
    Ok(runtime::status(&app))
}

/// A run starts; its outcome comes through `backup-changed`.
#[tauri::command(async)]
pub fn backup_now(app: AppHandle) {
    log::info!("backup: Back up now pressed");
    runtime::run_now(&app);
}

#[tauri::command(async)]
pub fn backup_set_audio(app: AppHandle, on: bool) -> Result<BackupStatus, BackupError> {
    log::info!("settings: backup audio → {on}");
    runtime::change(&app, |b| b.audio = on)?;
    runtime::changed(&app);
    Ok(runtime::status(&app))
}

/// The copies in Drive, newest first.
#[tauri::command]
pub async fn backup_copies(app: AppHandle) -> Result<Vec<BackupCopy>, BackupError> {
    let copies = job::copies(runtime::drive(&app).as_ref()).await?;
    Ok(copies
        .into_iter()
        .map(|f| BackupCopy {
            id: f.id,
            date: f.created,
            size: f.size,
        })
        .collect())
}

/// `wrong_phrase` touches nothing; on success Nexus restarts with the copy in place.
#[tauri::command]
pub async fn backup_restore(app: AppHandle, id: String, phrase: String) -> Result<(), BackupError> {
    log::info!("backup: restore of copy {id} started");
    runtime::restore(&app, &id, &phrase)
        .await
        .inspect_err(|e| log::warn!("backup: restore failed: {}", e.code()))
}

/// Forgets Drive's access on this PC only; the key stays, so connecting again goes on with the same phrase.
#[tauri::command]
pub async fn backup_disconnect(app: AppHandle) -> Result<BackupStatus, BackupError> {
    log::info!("backup: disconnecting Drive");
    runtime::drive(&app).disconnect().await?;
    runtime::changed(&app);
    Ok(runtime::status(&app))
}
