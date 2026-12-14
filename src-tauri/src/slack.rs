//! RF-68: a Slack message while Slack is minimized. Slack flashes its taskbar button when one arrives only if its own
//! setting says so, and always puts the unread count in its title ("… - 2 new items - Slack"); either one, a flash or
//! a count that grows, shows "New message in Slack", at most once every 30 s. Nothing of the message is read: only
//! the count in the title. Clicking the notification brings Slack to the front.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use tauri::{App, AppHandle, Listener, Manager};

use regex::Regex;

use crate::adapters::windows::shell_hook::{self, ShellEvent};
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::core::notifications::SLACK_MESSAGE;
use crate::i18n::text;
use crate::ports::{Notification, NotificationAction, Notifier};

const OPEN: &str = "slack.open";
const QUIET_FOR: Duration = Duration::from_secs(30);

/// The last notice shown: when, and Slack's window, for the click.
static LAST: Mutex<Option<(Instant, isize)>> = Mutex::new(None);
/// Each Slack window's last unread count, from its title.
static UNREAD: LazyLock<Mutex<HashMap<isize, u32>>> = LazyLock::new(Mutex::default);
/// The unread count in Slack's title, in the languages Slack shows it in ("2 new items", "2 elementos nuevos"…).
static COUNT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)(\d+)\s+(new|nuev|neu|nouv|nov)").expect("a valid pattern"));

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
    shell_hook::watch(move |event, window| changed(&handle, event, window));
}

fn changed(app: &AppHandle, event: ShellEvent, window: isize) {
    let slack =
        shell_hook::process_name(window).is_some_and(|name| name.eq_ignore_ascii_case("slack.exe"));
    if !slack {
        return;
    }
    let why = match event {
        ShellEvent::Flash => "its taskbar button flashed",
        ShellEvent::Redraw if more_unread(window) => "its unread count grew",
        ShellEvent::Redraw => return,
    };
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
    log::info!("Slack: {why} (minimized: {minimized}); notice shown: {shown}");
    if shown {
        notify(app);
    }
}

/// The title's unread count went up since the last title seen (a count that goes down or away is read).
fn more_unread(window: isize) -> bool {
    let count = COUNT
        .captures(&shell_hook::title(window))
        .and_then(|found| found[1].parse::<u32>().ok())
        .unwrap_or(0);
    let mut unread = UNREAD.lock().unwrap();
    let before = unread.insert(window, count).unwrap_or(0);
    count > before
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
