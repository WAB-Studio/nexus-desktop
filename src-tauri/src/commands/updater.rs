use serde::Serialize;
use tauri::AppHandle;

use crate::updater::{self, UpdateError};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheck {
    /// The newer version on GitHub Releases, if any.
    version: Option<String>,
    /// Why the last try to have it failed.
    failure: Option<UpdateError>,
}

/// RNF-14.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateCheck, UpdateError> {
    let (version, failure) = updater::check(&app).await?;
    Ok(UpdateCheck { version, failure })
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), UpdateError> {
    updater::install(&app).await
}

/// The version that is here and waits for Nexus to close.
#[tauri::command(async)]
pub fn update_ready(app: AppHandle) -> Option<String> {
    updater::ready(&app)
}
