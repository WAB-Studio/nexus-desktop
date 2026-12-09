pub mod adapters;
pub mod core;
pub mod modules;
pub mod ports;

mod commands;
mod i18n;
mod tray;

use std::sync::RwLock;

pub fn run() {
    tauri::Builder::default()
        .manage(RwLock::new(modules::registry()))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            tray::create(app)?;
            adapters::session::setup(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::modules::list_modules,
            commands::modules::set_module_enabled,
            commands::session::send_login_code,
            commands::session::login,
            commands::session::logout,
            commands::session::session_status,
            commands::session::connect_module,
            commands::session::set_module_key,
        ])
        .run(tauri::generate_context!())
        .expect("Nexus failed to start");
}
