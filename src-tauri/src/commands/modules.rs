use std::sync::RwLock;

use tauri::{AppHandle, Emitter, State};

use super::error::ErrorDto;
use crate::core::registry::{ModuleInfo, ModuleRegistry};
use crate::settings::SettingsState;

pub type Registry = RwLock<ModuleRegistry>;

/// Event carrying the new module list whenever one is turned on or off, or moved.
pub const MODULES_CHANGED: &str = "modules-changed";

#[tauri::command(async)]
pub fn list_modules(registry: State<Registry>) -> Vec<ModuleInfo> {
    registry.read().unwrap().list()
}

#[tauri::command(async)]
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

/// RF-07: the person dragged or moved an app in the sidebar; `order` is the enabled apps, in their new order.
#[tauri::command(async)]
pub fn set_module_order(
    app: AppHandle,
    registry: State<Registry>,
    settings: State<SettingsState>,
    order: Vec<String>,
) -> Result<(), ErrorDto> {
    let (order, modules) = {
        let mut registry = registry.write().unwrap();
        let order = registry.reorder_enabled(&order)?;
        (order, registry.list())
    };
    save_order(&app, &settings, order, modules)
}

/// Settings › Apps: back to the default order.
#[tauri::command(async)]
pub fn reset_module_order(
    app: AppHandle,
    registry: State<Registry>,
    settings: State<SettingsState>,
) -> Result<(), ErrorDto> {
    let modules = {
        let mut registry = registry.write().unwrap();
        registry.set_order(Vec::new());
        registry.list()
    };
    save_order(&app, &settings, Vec::new(), modules)
}

fn save_order(
    app: &AppHandle,
    settings: &SettingsState,
    order: Vec<String>,
    modules: Vec<ModuleInfo>,
) -> Result<(), ErrorDto> {
    if let Err(e) = app.emit(MODULES_CHANGED, modules) {
        log::warn!("module order not sent: {e}");
    }
    settings.update(|s| s.module_order = order)?;
    Ok(())
}
