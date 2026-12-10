//! RF-45: an accepted reminder of a meeting is notified once, on its day.

use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use super::follow_ups::{self, State};
use crate::core::notices::Notices;
use crate::ports::PortError;
use crate::ports::meeting_store::MeetingStore;

const EVERY: Duration = Duration::from_secs(15 * 60);

pub async fn watch(app: AppHandle) {
    loop {
        if let Err(e) = check(&app) {
            log::debug!("meeting reminders: {e}");
        }
        tokio::time::sleep(EVERY).await;
    }
}

fn check(app: &AppHandle) -> Result<(), PortError> {
    let Some(notices) = app.try_state::<Notices>() else {
        return Ok(());
    };
    let store = app.state::<Arc<dyn MeetingStore>>();
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    for due in store.due_reminders(&today)? {
        notices.once(
            &format!("meetings.reminder.{}", due.id),
            follow_ups::reminder(&due),
        );
        store.settle_follow_up(due.id, State::Reminded, None)?;
    }
    Ok(())
}
