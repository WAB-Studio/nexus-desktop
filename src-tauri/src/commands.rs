//! Comandos de Tauri: solo traducen entre la interfaz y el núcleo. Cada uno se declara
//! también en build.rs y se permite por ventana en capabilities/.

use std::sync::RwLock;

use tauri::{AppHandle, Emitter, State};

use crate::core::registry::{CommandError, ModuleInfo, ModuleRegistry};

pub type Registry = RwLock<ModuleRegistry>;

/// Evento con la lista nueva de módulos cada vez que uno se enciende o se apaga.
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
        .expect("la lista de módulos siempre se serializa");
    Ok(())
}
