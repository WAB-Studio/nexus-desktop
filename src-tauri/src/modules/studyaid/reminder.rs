//! RF-45: after some days without a studyAid session, one gentle notification a day that opens studyAid. Never
//! while a meeting records, never with studyAid off, and the person can turn it off or change the days.

use std::sync::Arc;
use std::time::{Duration, SystemTime};

use tauri::{App, AppHandle, Listener, Manager};

use super::ID;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::commands::modules::Registry;
use crate::core::held_notifier::HeldNotifier;
use crate::core::notices::Notices;
use crate::core::notifications;
use crate::core::settings::StudySettings;
use crate::i18n::text;
use crate::main_window;
use crate::modules::timelog::summary::day_of;
use crate::ports::activity::ActivityStore;
use crate::ports::{Notification, NotificationAction};

const OPEN: &str = "studyaid.open";
const CHECK_EVERY: Duration = Duration::from_secs(60 * 60);
const DAY: Duration = Duration::from_secs(86_400);

/// What the check needs to know about the moment.
pub struct Moment {
    pub now: SystemTime,
    pub enabled: bool,
    pub recording: bool,
}

/// Shows the reminder if it is due. Once a day: `Notices` remembers each day's kind. With
/// no session ever there is nothing to measure from, so it stays quiet.
pub fn check(
    store: &dyn ActivityStore,
    notices: &Notices,
    settings: &StudySettings,
    moment: &Moment,
) {
    if !moment.enabled || !settings.reminder || moment.recording {
        return;
    }
    let Ok(Some(last)) = store.last_study() else {
        return;
    };
    let days = settings.reminder_days.max(1);
    if moment.now.duration_since(last).unwrap_or_default() < DAY * days {
        return;
    }
    let kind = format!("studyaid.reminder.{}", day_of(moment.now));
    notices.once(
        &kind,
        Notification {
            kind: notifications::STUDY_REMINDER.into(),
            title: text("studyaid.reminder.title"),
            body: text("studyaid.reminder.body").replace("{{days}}", &days.to_string()),
            actions: vec![NotificationAction {
                id: OPEN.into(),
                label: text("studyaid.reminder.open"),
            }],
        },
    );
}

/// Checks every hour; the notification (or its button) opens studyAid's view.
pub fn setup(app: &App) {
    let handle = app.handle().clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        if serde_json::from_str::<String>(event.payload()).is_ok_and(|action| action == OPEN) {
            main_window::open_view(&handle, ID);
        }
    });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(CHECK_EVERY).await;
            check_now(&handle);
        }
    });
}

fn check_now(app: &AppHandle) {
    let (Some(notices), Some(held)) = (
        app.try_state::<Notices>(),
        app.try_state::<Arc<HeldNotifier>>(),
    ) else {
        return;
    };
    let registry = app.state::<Registry>();
    let moment = Moment {
        now: SystemTime::now(),
        enabled: registry.read().unwrap().enabled_module(ID).is_ok(),
        // Held notifications come out when a meeting ends: this one is skipped instead.
        recording: held.holding(),
    };
    let settings = app.state::<crate::settings::SettingsState>().get().study;
    let store = app.state::<Arc<SqlCipherStore>>();
    check(store.inner().as_ref(), &notices, &settings, &moment);
}
