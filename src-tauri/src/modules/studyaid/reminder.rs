//! RF-60: the study reminder follows studyAid's goals. Checked at most twice a day, late morning and evening; one
//! notification a day at most, only when the week is behind its goal pro-rated by the day or exercises or reviews pile
//! up, and it opens studyAid. Never while a meeting records, never with studyAid off. With no goal from studyAid
//! (never read, or nothing planned) or the goals switch off, the old rule: after `INACTIVE_DAYS` without a session.

use std::ops::Range;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use chrono::{DateTime, Datelike, NaiveDate, Timelike, Utc};
use tauri::{App, AppHandle, Listener, Manager};

use super::ID;
use super::goals::{self, Progress, StudyGoals};
use crate::adapters::store::SqlCipherStore;
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::commands::modules::Registry;
use crate::core::held_notifier::HeldNotifier;
use crate::core::notices::Notices;
use crate::core::notifications;
use crate::core::settings::StudySettings;
use crate::i18n::text;
use crate::main_window;
use crate::modules::timelog::summary::{bogota, day_of};
use crate::ports::activity::ActivityStore;
use crate::ports::{Notification, NotificationAction};

const OPEN: &str = "studyaid.open";
const TICK: Duration = Duration::from_secs(15 * 60);
/// Bogotá hours of the two checks: one from late morning, one in the evening.
const SLOTS: [Range<u32>; 2] = [11..18, 18..22];
/// Open exercises in one track, and reviews due, that are worth a notification even when the week is on track.
const PENDING_EXERCISES: u32 = 10;
const PENDING_REVIEWS: u32 = 30;
const INACTIVE_DAYS: u32 = 3;
const DAY: Duration = Duration::from_secs(86_400);

/// What the check needs to know about the moment.
pub struct Moment {
    pub now: SystemTime,
    pub enabled: bool,
    pub recording: bool,
}

/// Shows the reminder if it is due. Once a day: `Notices` remembers each day's kind.
pub fn check(
    store: &dyn ActivityStore,
    notices: &Notices,
    settings: &StudySettings,
    moment: &Moment,
) {
    if !moment.enabled || !settings.reminder || moment.recording {
        return;
    }
    let today = day_of(moment.now);
    let studied = goals::studied_this_week(store, moment.now);
    let goals = settings
        .goals
        .then(|| store.study_goals().ok().flatten())
        .flatten();
    let body = match goals.and_then(|g| Some((g.progress(studied, today)?, g))) {
        Some((progress, goals)) => nudge(&goals, progress, today),
        None => inactive(store, moment.now),
    };
    let Some(body) = body else {
        return;
    };
    notices.once(
        &format!("studyaid.reminder.{today}"),
        Notification {
            kind: notifications::STUDY_REMINDER.into(),
            title: text("studyaid.reminder.title"),
            body,
            actions: vec![NotificationAction {
                id: OPEN.into(),
                label: text("studyaid.reminder.open"),
            }],
        },
    );
}

/// What the week asks: behind the goal pro-rated by the days gone, and what piles up. None when all is on track.
fn nudge(goals: &StudyGoals, progress: Progress, today: NaiveDate) -> Option<String> {
    let passed = today.weekday().num_days_from_monday();
    let mut lines = Vec::new();
    if progress.done < progress.target * f64::from(passed) / 7.0 {
        let key = if progress.hours {
            "studyaid.reminder.behindHours"
        } else {
            "studyaid.reminder.behindExercises"
        };
        let left = match 7 - passed {
            1 => text("studyaid.reminder.lastDay"),
            days => text("studyaid.reminder.daysLeft").replace("{{days}}", &days.to_string()),
        };
        lines.push(
            text(key)
                .replace("{{done}}", &format!("{:.0}", progress.done))
                .replace("{{target}}", &format!("{:.0}", progress.target))
                .replace("{{left}}", &left),
        );
    }
    if let Some(track) = goals.most_pending().filter(|t| t.open >= PENDING_EXERCISES) {
        lines.push(
            text("studyaid.reminder.exercises")
                .replace("{{count}}", &track.open.to_string())
                .replace("{{track}}", &track.name),
        );
    }
    if goals.reviews >= PENDING_REVIEWS {
        lines.push(
            text("studyaid.reminder.reviews").replace("{{count}}", &goals.reviews.to_string()),
        );
    }
    (!lines.is_empty()).then(|| lines.join(" "))
}

/// The old rule, without goals: `INACTIVE_DAYS` since the last session. With no session ever, nothing to measure from.
fn inactive(store: &dyn ActivityStore, now: SystemTime) -> Option<String> {
    let last = store.last_study().ok().flatten()?;
    (now.duration_since(last).unwrap_or_default() >= DAY * INACTIVE_DAYS)
        .then(|| text("studyaid.reminder.body").replace("{{days}}", &INACTIVE_DAYS.to_string()))
}

/// Which of the day's checks `now` falls in, if any.
fn slot(now: SystemTime) -> Option<(NaiveDate, usize)> {
    let hour = DateTime::<Utc>::from(now).with_timezone(&bogota()).hour();
    let slot = SLOTS.iter().position(|hours| hours.contains(&hour))?;
    Some((day_of(now), slot))
}

/// Checks once in each slot, with the week read again first if studyAid runs; the notification (or its button)
/// opens studyAid's view.
pub fn setup(app: &App) {
    let handle = app.handle().clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        if serde_json::from_str::<String>(event.payload()).is_ok_and(|action| action == OPEN) {
            main_window::open_view(&handle, ID);
        }
    });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let mut checked = None;
        log::info!("studyAid: study reminder watch started");
        loop {
            tokio::time::sleep(TICK).await;
            let now = slot(SystemTime::now());
            if now.is_none() || now == checked {
                continue;
            }
            checked = now;
            goals::refresh(&handle).await;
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
