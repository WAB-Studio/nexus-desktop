//! Tauri commands, one file per area: they only translate between the UI and the core.
//! A new command also goes in `build.rs` (COMMANDS), in `lib.rs` (generate_handler) and in
//! `capabilities/<area>.json` for the windows that use it (RNF-08).

pub mod app_log;
pub mod backup;
pub mod bar;
pub mod claude_code;
pub mod consent;
pub mod data;
pub mod dictation;
pub mod error;
pub mod focus;
pub mod gmail;
pub mod inbox;
pub mod interpret;
pub mod meeting_copilot;
pub mod meeting_detail;
pub mod meeting_directory;
pub mod meeting_note;
pub mod meeting_notification;
pub mod meeting_player;
pub mod meeting_words;
pub mod meetings;
pub mod meetings_recording;
pub mod meetings_settings;
pub mod meetings_storage;
pub mod modules;
pub mod notifications;
pub mod outbox;
pub mod reminders;
pub mod review;
pub mod session;
pub mod settings;
pub mod studyaid;
pub mod studyaid_account;
pub mod studyaid_draw;
pub mod studyaid_files;
pub mod studyaid_flows;
pub mod studyaid_media;
pub mod studyaid_voice;
pub mod sync;
pub mod test_mcp;
pub mod tray;
pub mod updater;
pub mod view_cache;
pub mod wake;
pub mod window;
