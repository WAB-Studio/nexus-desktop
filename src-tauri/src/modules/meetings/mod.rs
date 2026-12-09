//! Meetings (RF-27, RF-28, RF-29): detects calls, asks before recording, records each app's
//! audio and the mic in chunks, and recovers recordings cut short. Off by default.

pub mod detect;
pub mod manifest;
pub mod recorder;
pub mod runtime;
pub mod service;
pub mod state;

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
