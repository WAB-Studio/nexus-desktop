//! Tells the person a recording can't be transcribed yet (RF-30): without a Deepgram key, one notification per
//! recording, whose button opens Settings.

use std::sync::Arc;

use tauri::{App, AppHandle, Listener, Manager};

use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::i18n::text;
use crate::main_window;
use crate::ports::{Notification, NotificationAction, Notifier};

const OPEN_SETTINGS: &str = "meetings.open_settings";

pub fn setup(app: &App) {
    let handle = app.handle().clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        if serde_json::from_str::<String>(event.payload())
            .is_ok_and(|action| action == OPEN_SETTINGS)
        {
            main_window::open_view(&handle, "settings");
        }
    });
}

pub fn no_key(app: &AppHandle) {
    let Some(notifier) = app.try_state::<Arc<dyn Notifier>>() else {
        return;
    };
    let notification = Notification {
        title: text("meetings.name"),
        body: text("meetings.noKey.body"),
        actions: vec![NotificationAction {
            id: OPEN_SETTINGS.into(),
            label: text("meetings.noKey.open"),
        }],
    };
    if let Err(e) = notifier.notify(notification) {
        log::warn!("Deepgram key notification not shown: {e}");
    }
}
