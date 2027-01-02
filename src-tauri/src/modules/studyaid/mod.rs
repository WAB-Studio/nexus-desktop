//! studyAid (RF-34, RF-35): the learning app whose data and decisions live on its own server. Here is its client: the
//! way to the server, the agents it asks for, the student's unsaved work and time, and the voice. Its view is one of
//! Nexus's own. Off by default, with no actions in the bar. Its sessions count as study time in TimeLog (RF-45), and a
//! reminder follows its weekly goals (RF-60).

pub mod active_time;
pub mod ahead;
pub mod drafts;
pub mod draw;
pub mod flow;
pub mod flows;
pub mod goals;
pub mod listening;
pub mod media;
pub mod news;
pub mod qwen;
pub mod reminder;
pub mod rest;
pub mod runtime;
pub mod saves;
pub mod sessions;
pub mod streams;
pub mod study_time;
pub mod time;
pub mod unsent;
pub mod voice;
pub mod work;

use crate::core::module::{ModuleSpec, ModuleView};

pub const ID: &str = "studyaid";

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
