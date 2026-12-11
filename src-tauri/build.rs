use std::{env, fs, path::Path};

// Every Tauri command is declared here and allowed per window in capabilities/ (RNF-08).
// One per line, so two branches adding commands don't conflict on the same line.
#[rustfmt::skip]
const COMMANDS: &[&str] = &[
    "list_modules",
    "set_module_enabled",
    "set_module_order",
    "reset_module_order",
    "set_bar_shortcut",
    "open_main_window",
    "ask_bar",
    "bar_focus_left_nexus",
    "meeting_prompts",
    "answer_meeting_prompt",
    "answer_meeting_server",
    "fit_meeting_prompt",
    "meeting_captions",
    "meeting_live",
    "ask_meeting",
    "meetings_now",
    "meetings_history",
    "meeting_transcript",
    "stop_meeting",
    "retry_meeting",
    "delete_meeting",
    "meeting_sources",
    "meeting_microphones",
    "start_meeting",
    "pause_meeting",
    "meeting_meter",
    "stop_meeting_meter",
    "meeting_recording_defaults",
    "set_meeting_recording_defaults",
    "change_meeting_others",
    "change_meeting_mic",
    "rename_meeting",
    "set_meeting_labels",
    "set_meeting_voices",
    "meeting_types",
    "add_meeting_type",
    "rename_meeting_type",
    "delete_meeting_type",
    "set_meeting_types",
    "meeting_labels",
    "add_meeting_label",
    "rename_meeting_label",
    "move_meeting_label",
    "delete_meeting_label",
    "meeting_people",
    "add_meeting_person",
    "rename_meeting_person",
    "set_meeting_me",
    "merge_meeting_people",
    "delete_meeting_person",
    "set_meeting_person_labels",
    "delete_meeting_audio",
    "delete_meeting_transcript",
    "archive_meeting",
    "show_meeting_summary",
    "summarise_meeting_again",
    "stop_meeting_summary",
    "set_meeting_action",
    "meeting_corrections",
    "save_meeting_correction",
    "delete_meeting_correction",
    "meeting_word_review",
    "meeting_corrections_seen",
    "meeting_word_forms",
    "find_meetings",
    "meetings_settings",
    "set_meetings_settings",
    "test_meeting_summaries",
    "meeting_cost",
    "approve_meeting",
    "meeting_notes",
    "send_meeting_note",
    "meetings_storage",
    "open_meetings_folder",
    "export_meetings",
    "free_meetings_audio",
    "set_deepgram_key",
    "interpret",
    "card_options",
    "card_problems",
    "cancel_interpret",
    "send_login_code",
    "login",
    "logout",
    "session_status",
    "confirm",
    "history",
    "sync_jobs",
    "retry_sync",
    "inbox_list",
    "inbox_accounts",
    "inbox_accept",
    "inbox_reject",
    "inbox_card",
    "save_recipient",
    "gmail_status",
    "gmail_connect",
    "gmail_disconnect",
    "show_web_view",
    "hide_web_views",
    "settings",
    "appearance",
    "set_language",
    "set_accent",
    "set_theme",
    "set_claude_model",
    "set_autostart",
    "set_wake_word",
    "set_wake_learn",
    "set_wake_screenshot",
    "wake_training_state",
    "record_wake_take",
    "save_wake_take",
    "cancel_wake_take",
    "train_wake_verifier",
    "forget_wake_voice",
    "import_wake_recordings",
    "set_study_reminder",
    "rules_files",
    "read_rules_file",
    "write_rules_file",
    "default_rules_file",
    "open_log",
    "database_size",
    "export_data",
    "delete_data",
    "check_update",
    "install_update",
    "test_mcp_start",
    "test_mcp_stop",
    "test_mcp_status",
    "report_bar_state",
    "set_whisper_model",
    "download_whisper_model",
    "whisper_gpu",
    "download_whisper_gpu",
    "cancel_whisper_gpu",
    "remove_whisper_gpu",
    "studyaid_start_dictation",
    "studyaid_stop_dictation",
    "notification_settings",
    "set_notification_kind",
];

fn main() {
    for lang in ["es", "en"] {
        merge_texts(lang);
    }
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri-build failed");
}

/// Merges `ui/i18n/<lang>/<area>.json` into `{ "<area>": {...} }` so Rust uses the same texts
/// as the UI, without a file list every task has to edit.
fn merge_texts(lang: &str) {
    let dir = Path::new("../ui/i18n").join(lang);
    println!("cargo:rerun-if-changed={}", dir.display());
    let areas: Vec<String> = fs::read_dir(&dir)
        .expect("missing ui/i18n")
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .map(|path| {
            let area = path.file_stem().unwrap().to_str().unwrap();
            format!("{area:?}: {}", fs::read_to_string(&path).unwrap())
        })
        .collect();
    let out = Path::new(&env::var("OUT_DIR").unwrap()).join(format!("{lang}.json"));
    fs::write(out, format!("{{{}}}", areas.join(","))).unwrap();
}
