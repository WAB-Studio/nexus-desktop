use tauri::AppHandle;

use crate::updater::{self, UpdateError};

/// The newer version on GitHub Releases, if any (RNF-14).
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, UpdateError> {
    updater::check(&app).await
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), UpdateError> {
    updater::install(&app).await
}
