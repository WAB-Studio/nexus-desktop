//! An activation survives a restart (a new version installed during a test round) until it expires: kept only in
//! the credential store, never in a file. Its address, without the key, also goes to `test-mcp-address.txt` in the
//! data folder, so the tester finds a new port.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use super::Scenario;
use crate::ports::SecretStore;

const ENTRY: &str = "test-mcp-activation";
const ADDRESS_FILE: &str = "test-mcp-address.txt";

#[derive(Serialize, Deserialize)]
pub struct Saved {
    pub key: String,
    pub port: u16,
    pub expires_at_ms: u64,
    pub scenario: Scenario,
}

pub fn load<R: Runtime>(app: &AppHandle<R>) -> Option<Saved> {
    let text = app.try_state::<Arc<dyn SecretStore>>()?.get(ENTRY).ok()??;
    serde_json::from_str(&text).ok()
}

pub fn save<R: Runtime>(app: &AppHandle<R>, saved: &Saved) {
    let Some(secrets) = app.try_state::<Arc<dyn SecretStore>>() else {
        return;
    };
    let text = serde_json::to_string(saved).expect("plain data");
    if let Err(e) = secrets.set(ENTRY, &text) {
        log::warn!("test MCP activation not saved: {e}");
    }
    let url = format!("http://127.0.0.1:{}/mcp", saved.port);
    if let Some(file) = address_file(app)
        && let Err(e) = fs::write(file, url)
    {
        log::warn!("test MCP address not written: {e}");
    }
}

pub fn clear<R: Runtime>(app: &AppHandle<R>) {
    if let Some(secrets) = app.try_state::<Arc<dyn SecretStore>>()
        && let Err(e) = secrets.delete(ENTRY)
    {
        log::warn!("test MCP activation not deleted: {e}");
    }
    if let Some(file) = address_file(app) {
        let _ = fs::remove_file(file);
    }
}

fn address_file<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    Some(app.path().app_data_dir().ok()?.join(ADDRESS_FILE))
}
