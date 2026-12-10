//! Reads "Your day" from the modules' state and sends its notification once each evening (RF-44).

use std::sync::Arc;
use std::time::Duration;

use chrono::{Local, NaiveDate, TimeZone};
use serde_json::json;
use tauri::{App, AppHandle, Emitter, Listener, Manager};

use super::{DUE_LIMIT, DaySummary, Due, MeetingDay, Part, Spent, Work};
use crate::adapters::store::SqlCipherStore;
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::commands::modules::Registry;
use crate::core::held_notifier::HeldNotifier;
use crate::core::notices::Notices;
use crate::core::outbox::Outbox;
use crate::i18n::text;
use crate::modules::homefund::{self, HomeFundConnector};
use crate::modules::timelog::rules::Exclusions;
use crate::modules::timelog::summary;
use crate::modules::{meetings, timelog, wordbook};
use crate::ports::activity::ActivityStore;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{ModuleConnector, Notification, NotificationAction, PortError};
use crate::settings::SettingsState;

/// The notification's button: opens Home, where the card is.
const OPEN: &str = "day_summary.open";
/// The evening hour came, or the notification was pressed: Home reads the card again.
pub const DAY_SUMMARY_READY: &str = "day-summary-ready";
const CHECK_EVERY: Duration = Duration::from_secs(60);

/// Runs after the notifier (`adapters::windows::toast::setup`).
pub fn setup(app: &App) {
    let handle = app.handle().clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        if serde_json::from_str::<String>(event.payload()).is_ok_and(|action| action == OPEN) {
            crate::main_window::open_view(&handle, "home");
            let _ = handle.emit(DAY_SUMMARY_READY, ());
        }
    });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move { watch(&handle).await });
}

async fn watch(app: &AppHandle) {
    let mut ready_on: Option<NaiveDate> = None;
    loop {
        let settings = app.state::<SettingsState>().get().day_summary;
        let now = Local::now().naive_local();
        if now.time() >= super::evening(&settings) && ready_on != Some(now.date()) {
            ready_on = Some(now.date());
            let _ = app.emit(DAY_SUMMARY_READY, ());
        }
        if let Some(notices) = app.try_state::<Notices>() {
            let recording = app
                .try_state::<Arc<HeldNotifier>>()
                .is_some_and(|held| held.holding());
            super::notify(&notices, &settings, now, recording, notification);
        }
        tokio::time::sleep(CHECK_EVERY).await;
    }
}

fn notification() -> Notification {
    Notification {
        title: text("window.home.day.title"),
        body: text("window.home.day.notification"),
        actions: vec![NotificationAction {
            id: OPEN.into(),
            label: text("window.home.day.open"),
        }],
    }
}

/// Each section on its own: one app down never hides the others, and an app that is off isn't read.
pub async fn read(app: &AppHandle) -> DaySummary {
    let settings = app.state::<SettingsState>().get().day_summary;
    let today = Local::now().date_naive();
    DaySummary {
        shown: Local::now().time() >= super::evening(&settings),
        money: match on(app, homefund::ID) {
            true => part(homefund::ID, money(app, today).await),
            false => Part::Off,
        },
        work: match on(app, timelog::ID) {
            true => part(timelog::ID, work(app, today)),
            false => Part::Off,
        },
        meetings: match on(app, meetings::ID) {
            true => part(meetings::ID, meetings(app, today)),
            false => Part::Off,
        },
        words: match on(app, wordbook::ID) {
            // A WordBook without `due_words` yet refuses the tool: the section stays hidden, as if off.
            true => match due(app).await {
                Err(PortError::Failed(e)) => {
                    log::debug!("day summary, wordbook: {e}");
                    Part::Off
                }
                read => part(wordbook::ID, read),
            },
            false => Part::Off,
        },
    }
}

fn on(app: &AppHandle, module: &str) -> bool {
    let registry = app.state::<Registry>();
    registry.read().unwrap().enabled_module(module).is_ok()
}

fn part<T>(module: &str, read: Result<T, PortError>) -> Part<T> {
    read.map_or_else(
        |e| {
            log::debug!("day summary, {module}: {e}");
            Part::Down
        },
        Part::Ready,
    )
}

async fn money(app: &AppHandle, today: NaiveDate) -> Result<Vec<Spent>, PortError> {
    let day = today.format("%Y-%m-%d").to_string();
    let totals = app
        .state::<Arc<HomeFundConnector>>()
        .query(
            "movement_totals",
            json!({ "kind": "expense", "from": day, "to": day }),
        )
        .await?;
    Ok(super::spent(&totals))
}

async fn due(app: &AppHandle) -> Result<Due, PortError> {
    let connector = app
        .state::<Arc<Outbox>>()
        .connector(wordbook::ID)
        .ok_or_else(|| PortError::Unavailable("no WordBook connector".into()))?;
    let answer = connector
        .query("due_words", json!({ "limit": DUE_LIMIT }))
        .await?;
    Ok(super::due(&answer))
}

fn work(app: &AppHandle, today: NaiveDate) -> Result<Work, PortError> {
    let store: Arc<dyn ActivityStore> = app.state::<Arc<SqlCipherStore>>().inner().clone();
    let (from, to) = summary::period_of(today);
    let events = store.between(from, to)?;
    let rules = app
        .path()
        .app_config_dir()
        .map_err(|e| PortError::Failed(e.to_string()))?
        .join("rules/timelog/exclude.txt");
    Ok(super::work(today, &events, &Exclusions::load(&rules)))
}

fn meetings(app: &AppHandle, today: NaiveDate) -> Result<Vec<MeetingDay>, PortError> {
    let store = app.state::<Arc<dyn MeetingStore>>();
    let start = |day: NaiveDate| {
        Local
            .from_local_datetime(&day.and_hms_opt(0, 0, 0).expect("midnight"))
            .earliest()
            .map_or(0, |at| at.timestamp_millis() as u64)
    };
    let (from, to) = (start(today), start(today + chrono::Days::new(1)));
    let mut days = Vec::new();
    for listed in store.list()? {
        if listed.archived || listed.started_at_ms < from || listed.started_at_ms >= to {
            continue;
        }
        if let Some(detail) = store.detail(listed.id)? {
            days.push(super::meeting_day(&detail));
        }
    }
    days.reverse(); // oldest first, as the day went
    Ok(days)
}
