//! RF-68: a Slack message while Slack is minimized. Slack flashes its taskbar button when one arrives, which is easy
//! to miss; then Nexus shows "New message in Slack", at most once every 30 s while it keeps flashing. Nothing of the
//! message is read (it can't be). Clicking the notification brings Slack to the front.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{App, AppHandle, Listener, Manager};

use crate::adapters::windows::shell_hook;
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::core::notifications::SLACK_MESSAGE;
use crate::i18n::text;
use crate::ports::{Notification, NotificationAction, Notifier};

const OPEN: &str = "slack.open";
const QUIET_FOR: Duration = Duration::from_secs(30);

/// The last notice shown: when, and Slack's window, for the click.
static LAST: Mutex<Option<(Instant, isize)>> = Mutex::new(None);

/// After the notifier.
pub fn setup(app: &App) {
    app.listen(NOTIFICATION_ACTION, |event| {
        let open =
            serde_json::from_str::<String>(event.payload()).is_ok_and(|action| action == OPEN);
        if open && let Some((_, window)) = *LAST.lock().unwrap() {
            shell_hook::bring_to_front(window);
        }
    });
    let handle = app.handle().clone();
    shell_hook::watch(move |window| flashed(&handle, window));
}

fn flashed(app: &AppHandle, window: isize) {
    let slack =
        shell_hook::process_name(window).is_some_and(|name| name.eq_ignore_ascii_case("slack.exe"));
    if !slack {
        return;
    }
    let minimized = shell_hook::is_minimized(window);
    let now = Instant::now();
    let shown = {
        let mut last = LAST.lock().unwrap();
        let quiet = last.is_some_and(|(at, _)| now.duration_since(at) < QUIET_FOR);
        let shown = minimized && !quiet;
        if shown {
            *last = Some((now, window));
        }
        shown
    };
    log::info!("Slack's taskbar button flashed (minimized: {minimized}); notice shown: {shown}");
    if shown {
        notify(app);
    }
}

fn notify(app: &AppHandle) {
    let Some(notifier) = app.try_state::<Arc<dyn Notifier>>() else {
        return;
    };
    let notification = Notification {
        kind: SLACK_MESSAGE.to_string(),
        title: text("app.name"),
        body: text("slack.newMessage"),
        actions: vec![NotificationAction {
            id: OPEN.into(),
            label: text("slack.open"),
        }],
    };
    if let Err(e) = notifier.notify(notification) {
        log::warn!("Slack notice not shown: {e}");
    }
}
