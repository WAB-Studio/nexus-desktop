//! studyAid (RF-34, RF-35): Wilson's local learning app, shown in the window. Nexus starts it when
//! its view opens and stops it when the window closes or the view stays left (RNF-02); its page
//! dictates with Nexus's local voice. Off by default, with no actions in the bar. Its sessions count as study time in
//! TimeLog (RF-45), and a reminder follows its weekly goals (RF-60).

pub mod goals;
pub mod reminder;
pub mod server;
pub mod sessions;
pub mod study_time;
pub mod voice;

use crate::core::module::{ModuleSpec, ModuleView};

pub const ID: &str = "studyaid";

pub fn spec() -> ModuleSpec {
    ModuleSpec {
        id: ID,
        actions: Vec::new(),
        rules: String::new(),
        view: ModuleView::Local,
        enabled_by_default: false,
        check: None,
    }
}
