//! Pending agent work (`app/shared/agent-work.ts`): what the server has to do with no one asking. Each item runs as the
//! flow `agent-work`.

use tauri::{App, AppHandle, Manager};
use tokio::sync::Notify;

/// Told when there may be more: the link is back, or the server said so.
#[derive(Default)]
pub struct Work {
    wake: Notify,
}

pub fn setup(app: &App) {
    app.manage(Work::default());
}

pub fn wake(app: &AppHandle) {
    if let Some(work) = app.try_state::<Work>() {
        work.wake.notify_one();
    }
}
