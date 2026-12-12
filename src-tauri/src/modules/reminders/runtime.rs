//! RF-62 in the app: the reminders' timer, their notification buttons, and Nexus's local MCP for other Claude apps.

use std::sync::Arc;

use tauri::{App, AppHandle, Emitter, Listener, Manager};
use uuid::Uuid;

use super::mcp::ReminderTools;
use crate::adapters::mcp::local::{self, LocalMcp};
use crate::adapters::store::SqlCipherStore;
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::commands::modules::Registry;
use crate::core::reminders::{DONE_ACTION, Reminders, SNOOZE_ACTION, SystemClock};
use crate::modules::meetings::mcp::{self as meetings_mcp, Archive};
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{Notification, Notifier, PortError, SecretStore};
use crate::testing::TestMcp;

/// Event with nothing: the upcoming reminders changed (added, moved, rung, cancelled).
pub const CHANGED: &str = "reminders-changed";

/// After the store; before the session, whose questions read them, and the outbox's connectors.
pub fn setup(app: &App) {
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    app.manage(Arc::new(Reminders::new(
        store,
        Arc::new(SystemClock),
        crate::i18n::text,
    )));
}

/// After the notifier and the meetings' store: rings what is due, then waits for the next one.
pub fn start(app: &App) {
    let reminders = app.state::<Arc<Reminders>>().inner().clone();
    let handle = app.handle().clone();
    let pressed = reminders.clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        let Ok(action) = serde_json::from_str::<String>(event.payload()) else {
            return;
        };
        let done = match (
            action.strip_prefix(SNOOZE_ACTION),
            action.strip_prefix(DONE_ACTION),
        ) {
            (Some(id), _) => Uuid::parse_str(id).map(|id| pressed.snooze(id).map(|_| ())),
            (_, Some(id)) => Uuid::parse_str(id).map(|id| pressed.done(id)),
            _ => return,
        };
        match done {
            Ok(Ok(())) => log::info!("reminder button pressed: {action}"),
            Ok(Err(e)) => log::warn!("reminder button not applied: {e}"),
            Err(_) => log::warn!("reminder button with an unreadable id"),
        }
        // An emit fails only while the app closes: nothing is left to tell.
        let _ = handle.emit(CHANGED, ());
    });

    let notifier: Arc<dyn Notifier> = Arc::new(NoToastWhileTesting {
        app: app.handle().clone(),
        inner: app.state::<Arc<dyn Notifier>>().inner().clone(),
    });
    let handle = app.handle().clone();
    let timer = reminders.clone();
    tauri::async_runtime::spawn(async move {
        let mut due = timer.start(notifier.as_ref());
        log::info!("reminders: timer started");
        loop {
            let wait = match &due {
                Ok(due) => timer.wait(due),
                Err(e) => {
                    log::warn!("reminders not read: {e}");
                    crate::core::reminders::LONGEST_WAIT
                }
            };
            let changed = tokio::select! {
                _ = tokio::time::sleep(wait) => false,
                _ = timer.changed() => true,
            };
            due = timer.ring_due(notifier.as_ref());
            if let Ok(rang) = &due
                && rang.rung > 0
            {
                log::info!("reminders: {} rang", rang.rung);
            }
            if changed || due.as_ref().is_ok_and(|due| due.rung > 0) {
                // An emit fails only while the app closes: nothing is left to tell.
                let _ = handle.emit(CHANGED, ());
            }
        }
    });

    serve_local_mcp(app, reminders);
}

fn serve_local_mcp(app: &App, reminders: Arc<Reminders>) {
    let key = match meetings_mcp::key(app.state::<Arc<dyn SecretStore>>().inner().as_ref()) {
        Ok(key) => key,
        Err(e) => {
            log::warn!("local MCP not served, no key: {e}");
            return;
        }
    };
    let handle = app.handle().clone();
    let server = LocalMcp {
        reminders: ReminderTools::for_claude_apps(reminders),
        meetings: Archive::new(app.state::<Arc<dyn MeetingStore>>().inner().clone()),
        meetings_on: Arc::new(move || {
            let registry = handle.state::<Registry>();
            registry
                .read()
                .unwrap()
                .enabled_module(crate::modules::meetings::ID)
                .is_ok()
        }),
    };
    tauri::async_runtime::spawn(local::serve(server, key));
}

/// RNF-07: during a test run a reminder rings for the test's record only, never as a real toast.
struct NoToastWhileTesting {
    app: AppHandle,
    inner: Arc<dyn Notifier>,
}

impl Notifier for NoToastWhileTesting {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        let testing = self
            .app
            .try_state::<TestMcp>()
            .is_some_and(|test| test.testing());
        if testing {
            log::info!("reminder rang during a test run: not shown");
            return Ok(());
        }
        self.inner.notify(notification)
    }
}
