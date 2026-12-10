use serde::Serialize;
use tauri::AppHandle;

use crate::updater::{self, UpdateError};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheck {
    /// The newer version on GitHub Releases, if any.
    version: Option<String>,
    /// Installing it failed last time; Nexus tries again by itself.
    install_failed: bool,
}

/// RNF-14.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateCheck, UpdateError> {
    Ok(UpdateCheck {
        version: updater::check(&app).await?,
        install_failed: updater::install_failed(&app),
    })
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), UpdateError> {
    updater::install(&app).await
}
