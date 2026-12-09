pub mod core;
pub mod modules;
pub mod ports;

mod adapters;
mod commands;
mod i18n;
mod tray;

use std::sync::RwLock;

pub fn run() {
    tauri::Builder::default()
        .manage(RwLock::new(modules::registry()))
        .setup(|app| {
            tray::create(app)?;
            modules::meetings::runtime::setup(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::modules::list_modules,
            commands::modules::set_module_enabled,
            commands::meetings::meeting_prompts,
            commands::meetings::answer_meeting_prompt,
        ])
        .run(tauri::generate_context!())
        .expect("Nexus failed to start");
}
