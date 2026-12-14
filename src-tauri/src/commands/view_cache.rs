//! The main window's kept reads (`adapters/view_cache.rs`): all of them at once when the window starts, one at a time
//! as they change.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde_json::Value;
use tauri::State;

use super::error::ErrorDto;
use crate::adapters::store::SqlCipherStore;
use crate::core::consent;
use crate::settings::SettingsState;

#[tauri::command(async)]
pub fn view_cache(db: State<Arc<SqlCipherStore>>) -> Result<BTreeMap<String, Value>, ErrorDto> {
    Ok(db.kept_views()?)
}

/// RF-64: nothing is kept before the privacy terms are accepted.
#[tauri::command(async)]
pub fn keep_view(
    db: State<Arc<SqlCipherStore>>,
    settings: State<SettingsState>,
    key: String,
    value: Value,
) -> Result<(), ErrorDto> {
    if consent::accepted(&settings.get()) {
        db.keep_view(&key, &value)?;
    }
    Ok(())
}
