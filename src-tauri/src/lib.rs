pub mod adapters;
pub mod core;
pub mod modules;
pub mod ports;

mod bar;
mod commands;
mod i18n;
mod main_window;
mod tray;

use std::sync::RwLock;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            // First: the modules' rules live in the config folder, and the other setups read the registry.
            app.manage(RwLock::new(modules::registry(
                &app.path().app_config_dir()?,
            )));
            tray::create(app)?;
            adapters::keyring::setup(app);
            commands::outbox::setup(app)?;
            bar::setup(app)?;
            modules::timelog::setup(app)?;
            modules::meetings::runtime::setup(app)?;
            adapters::claude::setup(app)?;
            adapters::session::setup(app);
            main_window::setup(app);
            modules::connect(app);
            adapters::windows::toast::setup(app);
            modules::homefund::runtime::setup(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::modules::list_modules,
            commands::modules::set_module_enabled,
            commands::bar::set_bar_shortcut,
            commands::meetings::meeting_prompts,
            commands::meetings::answer_meeting_prompt,
            commands::interpret::interpret,
            commands::interpret::card_options,
            commands::session::send_login_code,
            commands::session::login,
            commands::session::logout,
            commands::session::session_status,
            commands::outbox::confirm,
            commands::outbox::history,
            commands::outbox::queue,
            commands::inbox::inbox_list,
            commands::inbox::inbox_accounts,
            commands::inbox::inbox_accept,
            commands::inbox::inbox_reject,
            commands::inbox::inbox_card,
            commands::inbox::save_recipient,
            commands::gmail::gmail_status,
            commands::gmail::gmail_connect,
            commands::gmail::gmail_disconnect,
            commands::window::show_web_view,
            commands::window::hide_web_views,
        ])
        .run(tauri::generate_context!())
        .expect("Nexus failed to start");
}
