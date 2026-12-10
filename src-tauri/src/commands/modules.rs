use std::sync::RwLock;

use tauri::{AppHandle, Emitter, State};

use super::error::ErrorDto;
use crate::core::registry::{ModuleInfo, ModuleRegistry};
use crate::settings::SettingsState;

pub type Registry = RwLock<ModuleRegistry>;

/// Event carrying the new module list whenever one is turned on or off.
pub const MODULES_CHANGED: &str = "modules-changed";

#[tauri::command]
pub fn list_modules(registry: State<Registry>) -> Vec<ModuleInfo> {
    registry.read().unwrap().list()
}

#[tauri::command]
pub fn set_module_enabled(
    app: AppHandle,
    registry: State<Registry>,
    settings: State<SettingsState>,
    id: String,
    enabled: bool,
) -> Result<(), ErrorDto> {
    let modules = {
        let mut registry = registry.write().unwrap();
        registry.set_enabled(&id, enabled)?;
        registry.list()
    };
    if let Err(e) = app.emit(MODULES_CHANGED, modules) {
        log::warn!("module change not sent: {e}");
    }
    // Kept for the next start (RF-40).
    settings.update(|s| {
        s.modules.insert(id, enabled);
    })?;
    Ok(())
}
