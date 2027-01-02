//! The flow tests (SPEC test plan) as one test program: each file a module. Separate programs linked all of Nexus
//! once each, which was most of the time `cargo test` took.

#![allow(clippy::disallowed_methods)]

#[path = "../common/mod.rs"]
mod common;

mod ask_nexus;
mod backup;
mod claude_code;
mod claude_stderr_log;
mod data_range;
mod homefund_cards;
mod homefund_gmail;
mod homefund_inbox;
mod homefund_money;
mod homefund_outbox;
mod homefund_subscriptions;
mod inbox_review;
mod log_table;
mod mcp_connector;
mod meetings_attribution;
mod meetings_deepgram_network;
mod meetings_long;
mod meetings_many;
mod meetings_mcp;
mod meetings_meters;
mod meetings_notifications;
mod meetings_processing;
mod meetings_recording;
mod meetings_search;
mod meetings_sleep;
mod meetings_test_mode;
mod nodex_batch;
mod nodex_phrase;
mod offline;
mod outbox;
mod phrase_to_card;
mod receipt_photo;
mod reminders;
mod settings;
mod study_hours;
mod studyaid_backend;
mod studyaid_flows;
mod studyaid_news;
mod studyaid_proxy;
mod studyaid_saves;
mod studyaid_server;
mod studyaid_test_mode;
mod studyaid_time;
mod studyaid_voice;
mod studyaid_work;
mod test_mcp;
mod test_meetings_cleanup;
mod timelog_capture;
mod timelog_summary;
mod updater;
mod updater_install;
mod upgrades;
mod view_cache;
mod wake_store;
mod web_zoom;
mod webview_capabilities;
mod whisper_cost;
mod whisper_download;
mod wordbook_cards;
