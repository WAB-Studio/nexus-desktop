#![cfg_attr(test, allow(clippy::disallowed_methods))]

pub mod adapters;
pub mod core;
pub mod log_table;
pub mod logging;
pub mod modules;
pub mod ports;
pub mod screen;
pub mod testing;

mod bar;
pub mod claude_code;
mod commands;
mod dictation;
mod i18n;
mod look;
mod main_window;
mod nexus_views;
mod notifications;
mod other_screen;
mod placement;
mod quit;
mod settings;
mod slack;
mod tray;
mod tray_menu;
pub mod updater;
mod wake;
mod web_zoom;

use std::sync::{Arc, RwLock};

use tauri::Manager;

pub fn run() {
    // Two dependencies enable different rustls crypto providers (aws-lc-rs and ring); without picking one (aws-lc-rs), the
    // first TLS connection panics, and the release build aborts on any panic.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    // RNF-11: a panic aborts the release build (`panic = "abort"`); its message and place reach the log first.
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("panic: {info}");
        log::logger().flush();
        default_hook(info);
    }));
    let app = tauri::Builder::default()
        // First, as the plugin requires: a second launch exits and the running Nexus shows its window (RF-07).
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            // Windows' own start (RF-07) finding Nexus already running leaves it in the tray, as a first start would.
            if !args.iter().any(|arg| arg == settings::AUTOSTART_ARG) {
                main_window::open(app)
            }
        }))
        // Right after: everything below can log.
        .plugin(logging::plugin())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // Its link script would catch every `target="_blank"` click in every webview and send it to a command no webview
        // may call. Nexus opens links itself.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .arg(settings::AUTOSTART_ARG)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .register_asynchronous_uri_scheme_protocol(
            commands::meeting_player::SCHEME,
            commands::meeting_player::serve,
        )
        .register_asynchronous_uri_scheme_protocol(
            modules::studyaid::media::SCHEME,
            commands::studyaid_media::serve,
        )
        .setup(|app| {
            // A failed start says why in the log before Nexus exits (RNF-11).
            setup(app).inspect_err(|e| {
                log::error!("Nexus did not start: {e}");
                log::logger().flush();
            })
        })
        .invoke_handler(tauri::generate_handler![
            commands::consent::consent,
            commands::consent::accept_terms,
            commands::consent::quit,
            commands::modules::list_modules,
            commands::modules::set_module_enabled,
            commands::modules::set_module_order,
            commands::modules::reset_module_order,
            commands::bar::set_bar_shortcut,
            commands::bar::open_main_window,
            commands::bar::open_link,
            commands::bar::show_bar_result,
            commands::bar::bar_focus_left_nexus,
            commands::bar::log_bar_close,
            commands::meetings::meeting_prompts,
            commands::meetings::answer_meeting_prompt,
            commands::meetings::fit_meeting_prompt,
            commands::meeting_notification::meeting_notification,
            commands::meeting_notification::set_meeting_notification,
            commands::meeting_notification::meeting_notifications_shown,
            commands::meeting_notification::close_meeting_notification,
            commands::meetings::meeting_captions,
            commands::meeting_copilot::meeting_live,
            commands::meeting_copilot::ask_meeting,
            commands::meetings::meetings_now,
            commands::meetings::meetings_history,
            commands::meetings::meeting_transcript,
            commands::meetings::stop_meeting,
            commands::meetings::retry_meeting,
            commands::meetings::delete_meeting,
            commands::meetings_recording::meeting_sources,
            commands::meetings_recording::meeting_microphones,
            commands::meetings_recording::start_meeting,
            commands::meetings_recording::pause_meeting,
            commands::meetings_recording::meeting_meter,
            commands::meetings_recording::stop_meeting_meter,
            commands::meetings_recording::meeting_recording_defaults,
            commands::meetings_recording::change_meeting_others,
            commands::meetings_recording::change_meeting_mic,
            commands::meetings::rename_meeting,
            commands::meetings::set_meeting_labels,
            commands::meetings::set_meeting_voices,
            commands::meeting_directory::meeting_types,
            commands::meeting_directory::add_meeting_type,
            commands::meeting_directory::rename_meeting_type,
            commands::meeting_directory::delete_meeting_type,
            commands::meeting_directory::set_meeting_types,
            commands::meeting_directory::meeting_labels,
            commands::meeting_directory::add_meeting_label,
            commands::meeting_directory::rename_meeting_label,
            commands::meeting_directory::move_meeting_label,
            commands::meeting_directory::delete_meeting_label,
            commands::meeting_directory::meeting_people,
            commands::meeting_directory::add_meeting_person,
            commands::meeting_directory::rename_meeting_person,
            commands::meeting_directory::set_meeting_me,
            commands::meeting_directory::merge_meeting_people,
            commands::meeting_directory::delete_meeting_person,
            commands::meeting_directory::set_meeting_person_labels,
            commands::meetings::delete_meeting_audio,
            commands::meetings::delete_meeting_transcript,
            commands::meeting_detail::archive_meeting,
            commands::meeting_note::remove_meeting_note,
            commands::meeting_note::restore_meeting_note,
            commands::meeting_note::check_meeting_note,
            commands::meeting_detail::show_meeting_summary,
            commands::meeting_detail::summarise_meeting_again,
            commands::meeting_detail::stop_meeting_summary,
            commands::meeting_detail::set_meeting_action,
            commands::meetings::set_deepgram_key,
            commands::meetings::remove_deepgram_key,
            commands::meetings_settings::meeting_corrections,
            commands::meetings_settings::save_meeting_correction,
            commands::meetings_settings::delete_meeting_correction,
            commands::meeting_words::meeting_word_review,
            commands::meeting_words::meeting_corrections_seen,
            commands::meeting_words::meeting_word_forms,
            commands::meetings_settings::find_meetings,
            commands::meetings_settings::meetings_settings,
            commands::meetings_settings::set_meetings_settings,
            commands::meetings_settings::test_meeting_summaries,
            commands::meetings_settings::meeting_cost,
            commands::meetings_settings::approve_meeting,
            commands::meetings_settings::meeting_notes,
            commands::meetings_settings::send_meeting_note,
            commands::meetings_storage::meetings_storage,
            commands::meetings_storage::open_meetings_folder,
            commands::meetings_storage::export_meetings,
            commands::meetings_storage::free_meetings_audio,
            commands::interpret::interpret,
            commands::interpret::card_options,
            commands::interpret::card_problems,
            commands::interpret::cancel_interpret,
            commands::session::send_login_code,
            commands::session::login,
            commands::session::logout,
            commands::session::session_status,
            commands::outbox::confirm,
            commands::outbox::history,
            commands::sync::sync_jobs,
            commands::sync::retry_sync,
            commands::inbox::inbox_list,
            commands::inbox::inbox_accounts,
            commands::inbox::inbox_accept,
            commands::inbox::inbox_reject,
            commands::inbox::inbox_card,
            commands::inbox::save_recipient,
            commands::inbox::inbox_notes,
            commands::inbox::dismiss_inbox_note,
            commands::gmail::gmail_accounts,
            commands::gmail::gmail_add,
            commands::gmail::gmail_remove,
            commands::review::review_open,
            commands::review::review_send,
            commands::review::review_apply,
            commands::window::show_web_view,
            commands::window::hide_web_views,
            commands::window::web_zoom,
            commands::window::reset_web_zoom,
            commands::window::step_web_zoom,
            commands::window::zoom_window,
            commands::settings::settings,
            commands::settings::appearance,
            commands::settings::set_language,
            commands::settings::set_accent,
            commands::settings::set_theme,
            commands::settings::set_claude_model,
            commands::claude_code::claude_code,
            commands::claude_code::update_claude_code,
            commands::claude_code::set_claude_auto_update,
            commands::settings::set_autostart,
            commands::settings::set_wake_word,
            commands::settings::set_wake_learn,
            commands::settings::set_wake_screenshot,
            commands::wake::wake_training_state,
            commands::wake::record_wake_take,
            commands::wake::save_wake_take,
            commands::wake::cancel_wake_take,
            commands::wake::train_wake_verifier,
            commands::wake::forget_wake_voice,
            commands::wake::import_wake_recordings,
            commands::settings::set_study_reminder,
            commands::settings::study_goals,
            commands::settings::rules_files,
            commands::settings::read_rules_file,
            commands::settings::write_rules_file,
            commands::settings::default_rules_file,
            commands::settings::open_log,
            commands::notifications::notification_settings,
            commands::notifications::set_notification_kind,
            commands::tray::tray_menu,
            commands::tray::tray_menu_action,
            commands::tray::fit_tray_menu,
            commands::focus::focus_state,
            commands::focus::set_focus,
            commands::focus::set_focus_lists,
            commands::focus::focus_suggestions,
            commands::data::database_size,
            commands::data::export_data,
            commands::data::delete_data,
            commands::view_cache::view_cache,
            commands::view_cache::keep_view,
            commands::updater::check_update,
            commands::updater::install_update,
            commands::updater::update_ready,
            commands::test_mcp::test_mcp_start,
            commands::test_mcp::test_mcp_stop,
            commands::test_mcp::test_mcp_status,
            commands::test_mcp::report_bar_state,
            commands::dictation::set_whisper_model,
            commands::dictation::download_whisper_model,
            commands::dictation::cancel_whisper_model,
            commands::dictation::cancel_dictation,
            commands::dictation::dictation_field,
            commands::dictation::whisper_gpu,
            commands::dictation::download_whisper_gpu,
            commands::dictation::cancel_whisper_gpu,
            commands::dictation::remove_whisper_gpu,
            commands::studyaid::studyaid_request,
            commands::studyaid::studyaid_stream,
            commands::studyaid::studyaid_stop_stream,
            commands::studyaid::studyaid_link,
            commands::studyaid::studyaid_reconnect,
            commands::studyaid_account::studyaid_export,
            commands::studyaid_account::studyaid_delete_data,
            commands::studyaid_flows::studyaid_run_flow,
            commands::studyaid_flows::studyaid_watch_flow,
            commands::studyaid_flows::studyaid_stop_flow,
            commands::studyaid_flows::studyaid_flows,
            commands::studyaid_flows::studyaid_usage_limit,
            commands::studyaid_files::studyaid_open_file,
            commands::studyaid_files::studyaid_edit_file,
            commands::studyaid_files::studyaid_flush_work,
            commands::studyaid_files::studyaid_unsaved_files,
            commands::studyaid_files::studyaid_file_conflict,
            commands::studyaid_files::studyaid_resolve_file,
            commands::studyaid_files::studyaid_active,
            commands::studyaid_files::studyaid_away,
            commands::studyaid_voice::studyaid_start_recording,
            commands::studyaid_voice::studyaid_stop_recording,
            commands::studyaid_voice::studyaid_stop_dictation,
            commands::studyaid_voice::studyaid_say,
            commands::studyaid_voice::studyaid_voices,
            commands::studyaid_voice::studyaid_prepare_voice,
            commands::studyaid_voice::studyaid_qwen,
            commands::studyaid_voice::choose_studyaid_qwen,
            commands::studyaid_voice::set_studyaid_qwen_full,
            commands::studyaid_voice::download_studyaid_qwen,
            commands::studyaid_voice::cancel_studyaid_qwen,
            commands::studyaid_voice::remove_studyaid_qwen,
            commands::studyaid_rest::studyaid_break,
            commands::studyaid_rest::studyaid_shown,
            commands::studyaid_rest::studyaid_break_notice,
            commands::studyaid_rest::set_studyaid_break_notice,
            commands::studyaid_draw::studyaid_drawing,
            commands::studyaid_draw::studyaid_drawn,
            commands::studyaid_draw::studyaid_sound,
            commands::reminders::upcoming_reminders,
            commands::reminders::cancel_upcoming_reminder,
            commands::reminders::move_reminder,
            commands::reminders::local_mcp,
            commands::backup::backup_status,
            commands::backup::backup_connect,
            commands::backup::backup_activate,
            commands::backup::backup_confirm,
            commands::backup::backup_now,
            commands::backup::backup_set_audio,
            commands::backup::backup_copies,
            commands::backup::backup_restore,
            commands::backup::backup_disconnect,
            commands::app_log::log_ui_events,
            commands::app_log::log_journey,
            commands::app_log::log_entries,
            commands::app_log::clear_log,
        ])
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(e) => {
            log::error!("Nexus did not start: {e}");
            log::logger().flush();
            std::process::exit(1);
        }
    };
    app.run(|app, event| {
        if let tauri::RunEvent::ExitRequested { code, api, .. } = &event
            && quit::held(app, *code)
        {
            api.prevent_exit();
            return;
        }
        // RF-28: a quit (tray, update) ends a recording cleanly, so the next start has nothing to recover.
        if let tauri::RunEvent::ExitRequested { .. } = event {
            modules::meetings::runtime::end_on_exit(app);
        }
    });
}

/// Every part's setup, in order.
fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // First, so every line of this start follows it in the log.
    log::info!(
        "started, version v{}, session {}",
        app.package_info().version,
        log_table::SESSION.as_str()
    );
    let update = updater::look(app);
    // RF-66: a restored copy goes in place before anything reads the settings, the rules or the store.
    modules::backup::restore::apply_at_start(
        &app.path().app_data_dir()?,
        &app.path().app_config_dir()?,
    );
    // First: the modules' rules live in the config folder, and the other setups read the registry.
    app.manage(RwLock::new(modules::registry(
        &app.path().app_config_dir()?,
    )));
    // Then the person's settings, applied before anything shows text or reads one.
    settings::setup(app)?;
    let saved = app.state::<settings::SettingsState>().get();
    notifications::setup(app);
    tray::create(app)?;
    tray::set_muted(app.handle(), notifications::muted(app.handle()));
    adapters::keyring::setup(app);
    commands::outbox::setup(app)?;
    // RF-67: the log table's writer, once the store is open.
    log_table::start(
        app.state::<Arc<adapters::store::SqlCipherStore>>()
            .inner()
            .clone(),
    );
    // Before the runtimes whose background jobs report to it (RF-39).
    app.manage(core::background::BackgroundJobs::default());
    modules::reminders::runtime::setup(app);
    testing::setup(app)?;
    // After the store, the background jobs and the test MCP.
    modules::backup::runtime::setup(app);
    app.manage(Arc::new(screen::HeldScreen::default()));
    app.manage(commands::review::ReviewState::default());
    bar::setup(app, saved.shortcut.as_deref())?;
    look::setup(app);
    // RNF-15: the Windows adapters are picked here; the modules see only the ports.
    modules::wordbook::shortcut::setup(app, || {
        Ok(Box::new(adapters::windows::selection::UiaSelection::new()?))
    });
    dictation::setup(
        app,
        Arc::new(testing::hearing::Microphone {
            app: app.handle().clone(),
            real: adapters::windows::audio_capture::WasapiCapture,
        }),
    )?;
    modules::timelog::setup(app)?;
    modules::meetings::runtime::setup(app)?;
    wake::setup(app)?;
    adapters::claude::setup(app, saved.claude_model)?;
    commands::meetings_settings::apply(app.handle(), &saved.meetings);
    adapters::session::setup(app);
    modules::studyaid::runtime::setup(app);
    main_window::setup(app);
    modules::connect(app);
    adapters::windows::toast::setup(app);
    slack::setup(app);
    modules::studyaid::reminder::setup(app);
    modules::reminders::runtime::start(app);
    modules::studyaid::study_time::setup(app);
    modules::homefund::runtime::setup(app);
    // After the notifier and the store; puts the proxy back in line with the saved switch (RF-59).
    modules::focus::runtime::setup(app)?;
    claude_code::setup(app);
    // Last: a test run from before a restart comes back once everything it drives is set up.
    testing::resume(app.handle());
    // RF-07: launched by the person, the window opens, once an update had its turn (RNF-14); started with Windows, Nexus
    // stays in the tray. RF-64: but not with terms to accept, which stop everything meanwhile.
    let opens = !settings::stays_in_tray(std::env::args()) || !settings::consented(app.handle());
    updater::setup(app, update, opens);
    // Its time stamp measures the start (RNF-03): the tray icon shows once setup returns.
    log::info!("ready");
    Ok(())
}
