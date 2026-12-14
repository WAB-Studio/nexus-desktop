//! The Gmail reader's accounts (RF-14): Settings lists them, adds one and removes one.

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::adapters::google::Gmail;
use crate::core::background::{BackgroundJobs, Job};
use crate::modules::homefund::gmail::Progress;
use crate::modules::homefund::runtime::gmail_progress;
use crate::ports::PortError;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GmailAccount {
    address: String,
    /// Unix ms of the last clean round, `null` before the first.
    read_ms: Option<u64>,
    /// The last round's error code (`sign_in_required`, `unavailable`, `failed`), `null` when it read.
    error: Option<String>,
}

#[tauri::command(async)]
pub fn gmail_accounts(app: AppHandle, gmail: State<Gmail>) -> Result<Vec<GmailAccount>, PortError> {
    let addresses = gmail.addresses()?;
    let progress = Progress::load(
        &gmail_progress(&app)?,
        addresses.first().map(String::as_str),
    )
    .unwrap_or_default();
    Ok(addresses
        .into_iter()
        .map(|address| {
            let mark = progress.mark(&address);
            GmailAccount {
                read_ms: mark.and_then(|m| m.read_at).map(|s| s * 1000),
                error: mark.and_then(|m| m.error.clone()),
                address,
            }
        })
        .collect())
}

/// Opens Google's consent page in the browser and waits for it; returns the address. The same address again
/// renews its access (Reconnect). The reader runs right away.
#[tauri::command]
pub async fn gmail_add(
    gmail: State<'_, Gmail>,
    jobs: State<'_, BackgroundJobs>,
) -> Result<String, PortError> {
    let address = gmail
        .add(|url| {
            if let Err(e) = tauri_plugin_opener::open_url(url, None::<&str>) {
                log::warn!("gmail: could not open the browser: {e}");
            }
        })
        .await
        .inspect_err(|e| log::warn!("gmail: account not added: {}", e.summary()))?;
    log::info!("gmail: account added");
    jobs.retry_now(Job::Gmail);
    Ok(address)
}

#[tauri::command]
pub async fn gmail_remove(gmail: State<'_, Gmail>, address: String) -> Result<(), PortError> {
    log::info!("gmail: removing an account");
    gmail.remove(&address).await
}
