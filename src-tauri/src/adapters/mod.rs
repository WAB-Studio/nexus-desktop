//! Implementations of the `ports` traits, one file (or folder) per concern.

pub mod activity_memory;
pub mod browser_history;
#[cfg(windows)]
pub mod windows;
