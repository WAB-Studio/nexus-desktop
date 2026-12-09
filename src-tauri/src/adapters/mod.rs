//! Implementations of the `ports` traits, one file (or folder) per concern.

pub mod activity_memory;
pub mod browser_history;
pub mod claude;
pub mod google;
pub mod homefund_email;
pub mod keyring;
pub mod mcp;
pub mod session;
pub mod store;
pub mod supabase;
#[cfg(windows)]
pub mod windows;
