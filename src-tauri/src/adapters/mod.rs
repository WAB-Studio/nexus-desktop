//! Implementations of the `ports` traits, one file (or folder) per concern.

pub mod activity_store;
pub mod backup_store;
pub mod bearer;
pub mod browser_history;
pub mod claude;
pub mod data_range;
pub mod deepgram;
pub mod download;
pub mod google;
pub mod homefund_email;
pub mod keyring;
pub mod local_server;
pub mod log_store;
pub mod mcp;
pub mod meeting_store;
pub mod nodex_trash;
pub mod pack;
pub mod piper;
pub mod qwen;
pub mod reminder_store;
pub mod resident;
pub mod session;
pub mod speaking;
pub mod store;
pub mod studyaid;
pub mod studyaid_store;
pub mod supabase;
pub mod timelog_ingest;
pub mod view_cache;
pub mod wake_store;
pub mod whisper;
#[cfg(windows)]
pub mod windows;
