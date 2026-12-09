use std::sync::RwLock;

use tauri::{AppHandle, Emitter, State};

use crate::core::registry::{CommandError, ModuleInfo, ModuleRegistry};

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
    id: String,
    enabled: bool,
) -> Result<(), CommandError> {
    let modules = {
        let mut registry = registry.write().unwrap();
        registry.set_enabled(&id, enabled)?;
        registry.list()
    };
    app.emit(MODULES_CHANGED, modules)
        .expect("the module list always serializes");
    Ok(())
}
