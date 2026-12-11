//! Tells the person a recording can't be transcribed yet (RF-30): without a Deepgram key, one notification, and only
//! when a recording that ended in this run needs it. Meetings already waiting at a start, a resume or an update show
//! in the Meetings view, never as notifications.

use std::sync::OnceLock;

use tauri::{App, Listener};

use super::manifest;
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::core::notices::Notices;
use crate::i18n::text;
use crate::main_window;
use crate::ports::{Notification, NotificationAction};

const OPEN_SETTINGS: &str = "meetings.open_settings";
/// "Later" only closes the notification: nothing listens for it.
const LATER: &str = "meetings.later";
/// The condition `Notices` remembers: told once until a key is saved.
pub const NO_KEY: &str = "meetings.deepgram_key";

/// When this run began: a recording that ended before it was already waiting.
static STARTED_MS: OnceLock<u64> = OnceLock::new();

pub fn setup(app: &App) {
    STARTED_MS.get_or_init(manifest::now_ms);
    let handle = app.handle().clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        if serde_json::from_str::<String>(event.payload())
            .is_ok_and(|action| action == OPEN_SETTINGS)
        {
            // Meetings ⚙ › Deepgram, where the key goes (`ui/meetings/settingsLink.ts`).
            main_window::open_view(&handle, "meetings-settings-deepgram");
        }
    });
}

/// After a try that couldn't reach Deepgram. `ended_at_ms`: when each recording of the group ended.
pub fn after_wait(notices: &Notices, has_key: bool, ended_at_ms: &[Option<u64>]) {
    let started = *STARTED_MS.get_or_init(manifest::now_ms);
    missing_key(notices, has_key, ended_at_ms, started);
}

/// RF-30: only a recording that ended since `run_started_ms` may tell; with a key, the next missing one is new.
pub fn missing_key(
    notices: &Notices,
    has_key: bool,
    ended_at_ms: &[Option<u64>],
    run_started_ms: u64,
) {
    if has_key {
        notices.resolved(NO_KEY);
        return;
    }
    if !ended_at_ms
        .iter()
        .any(|ended| ended.is_some_and(|at| at >= run_started_ms))
    {
        return;
    }
    // One grouped notification for every recording of the group, as the redesign words it.
    let count = ended_at_ms.len();
    let (title, body) = match count {
        1 => (
            text("meetings.noKey.titleOne"),
            text("meetings.noKey.bodyOne"),
        ),
        _ => (
            text("meetings.noKey.titleMany").replace("{{count}}", &count.to_string()),
            text("meetings.noKey.bodyMany"),
        ),
    };
    notices.once(
        NO_KEY,
        Notification {
            kind: NO_KEY.into(),
            title,
            body,
            actions: vec![
                NotificationAction {
                    id: OPEN_SETTINGS.into(),
                    label: text("meetings.noKey.open"),
                },
                NotificationAction {
                    id: LATER.into(),
                    label: text("meetings.noKey.later"),
                },
            ],
        },
    );
}
