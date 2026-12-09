//! TimeLog: the tracker that replaces ActivityWatch (RF-20, RF-21, RF-22, RNF-09).

pub mod event;
pub mod rules;
pub mod service;
pub mod tracker;

use std::sync::Arc;

use tauri::{App, Manager};

use self::rules::Exclusions;
use self::service::TrackerService;
use self::tracker::Sources;
use crate::adapters::activity_memory::MemoryActivityStore;
use crate::adapters::browser_history::FileHistory;
use crate::adapters::windows::address_bar::UiaAddressBar;
use crate::adapters::windows::foreground::Win32Foreground;

/// Starts the tracker (TimeLog is on by default) and leaves the `TrackerService` in Tauri's state for the
/// module's switch. The person's exclusion list is `rules/timelog/exclude.txt` in the app's config folder.
pub fn setup(app: &App) -> tauri::Result<()> {
    let rules = app
        .path()
        .app_config_dir()?
        .join("rules/timelog/exclude.txt");
    let service = TrackerService::new(
        Arc::new(|| {
            Ok(Sources {
                watcher: Box::new(Win32Foreground),
                bar: Box::new(UiaAddressBar::new()?),
                history: Box::new(FileHistory::discover()),
            })
        }),
        Arc::new(move || Exclusions::load(&rules)),
        // Replaced by the encrypted store (T01) at integration.
        Arc::new(MemoryActivityStore::default()),
    );
    service.start();
    app.manage(service);
    Ok(())
}
