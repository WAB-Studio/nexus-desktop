//! Meetings (RF-27 to RF-33): detects calls, asks before recording, records each app's audio and
//! the mic in chunks, recovers recordings cut short, transcribes them, writes their note in Nodex
//! and serves them read-only over a local MCP. Off by default.

pub mod again;
pub mod approval;
pub mod artifacts;
pub mod attribution;
pub mod captions;
pub mod copilot;
pub mod corrections;
pub mod cost;
pub mod defaults;
pub mod detect;
pub mod directory;
pub mod discord;
pub mod edit;
pub mod export;
pub mod flac;
pub mod forget;
pub mod import;
pub mod live;
pub mod manifest;
pub mod mcp;
pub mod meter;
pub mod mistakes;
pub mod model;
pub mod note;
pub mod note_wait;
pub mod notice;
pub mod notification;
pub mod overview;
pub mod player;
pub mod processing;
pub mod recorder;
pub mod renote;
pub mod runtime;
pub mod search;
pub mod service;
pub mod sources;
pub mod state;
pub mod storage;
pub mod summary;
pub mod sync;
pub mod tombstone;
pub mod transcript;

use crate::core::module::{ModuleSpec, ModuleView};

pub const ID: &str = "meetings";

pub fn spec() -> ModuleSpec {
    ModuleSpec {
        id: ID,
        actions: Vec::new(),
        rules: String::new(),
        view: ModuleView::Native,
        enabled_by_default: false,
        check: None,
    }
}
