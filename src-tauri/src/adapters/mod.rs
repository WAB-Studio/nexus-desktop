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

/// Waits for `future` from code that isn't async, on any thread. `block_on` by itself panics on one of the runtime's,
/// where a synchronous command runs, and a panic closes Nexus: so nothing else calls it (`clippy.toml`).
#[allow(clippy::disallowed_methods)]
pub fn wait<F: Future>(future: F) -> F::Output {
    tokio::task::block_in_place(|| tauri::async_runtime::block_on(future))
}
