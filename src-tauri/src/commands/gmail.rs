//! The Gmail reader's account (RF-14): Settings shows it and connects or disconnects it.

use tauri::{AppHandle, State};

use crate::adapters::google::Gmail;
use crate::modules::homefund::runtime::gmail_progress;
use crate::ports::PortError;

/// The connected address, or `null`.
#[tauri::command]
pub fn gmail_status(gmail: State<Gmail>) -> Result<Option<String>, PortError> {
    gmail.address()
}

/// Opens Google's consent page in the browser and waits for it; returns the address.
#[tauri::command]
pub async fn gmail_connect(gmail: State<'_, Gmail>) -> Result<String, PortError> {
    gmail
        .connect(|url| {
            if let Err(e) = tauri_plugin_opener::open_url(url, None::<&str>) {
                log::warn!("gmail: could not open the browser: {e}");
            }
        })
        .await
}

#[tauri::command]
pub async fn gmail_disconnect(app: AppHandle, gmail: State<'_, Gmail>) -> Result<(), PortError> {
    gmail.disconnect().await?;
    match std::fs::remove_file(gmail_progress(&app)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(PortError::Failed(e.to_string())),
        _ => Ok(()),
    }
}
