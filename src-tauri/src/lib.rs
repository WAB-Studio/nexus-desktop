pub mod adapters;
pub mod core;
pub mod modules;
pub mod ports;

mod bar;
mod commands;
mod i18n;
mod tray;

use std::sync::RwLock;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .manage(RwLock::new(modules::registry()))
        .setup(|app| {
            tray::create(app)?;
            adapters::keyring::setup(app);
            commands::outbox::setup(app)?;
            bar::setup(app)?;
            modules::timelog::setup(app)?;
            modules::meetings::runtime::setup(app)?;
            adapters::claude::setup(app)?;
            adapters::session::setup(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::modules::list_modules,
            commands::modules::set_module_enabled,
            commands::bar::set_bar_shortcut,
            commands::meetings::meeting_prompts,
            commands::meetings::answer_meeting_prompt,
            commands::interpret::interpret,
            commands::session::send_login_code,
            commands::session::login,
            commands::session::logout,
            commands::session::session_status,
            commands::session::connect_module,
            commands::session::set_module_key,
            commands::outbox::confirm,
            commands::outbox::history,
            commands::outbox::queue,
        ])
        .run(tauri::generate_context!())
        .expect("Nexus failed to start");
}
