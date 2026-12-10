//! RF-44: "Your day", the evening card on Home and its one notification. Built only from what the modules already
//! read: HomeFund's `movement_totals`, TimeLog's local events, the local meetings and WordBook's `due_words`.
//! Nothing is written anywhere.

pub mod runtime;

use chrono::{NaiveDate, NaiveDateTime, NaiveTime};
use serde::Serialize;
use serde_json::Value;

use crate::core::notices::Notices;
use crate::core::settings::DaySummarySettings;
use crate::modules::meetings::model::{ActionState, Detail};
use crate::modules::timelog::event::ActivityEvent;
use crate::modules::timelog::rules::Exclusions;
use crate::modules::timelog::summary;
use crate::ports::Notification;

/// The apps named under the hours; the rest only count in the total.
const TOP_APPS: usize = 3;
/// `due_words`' own maximum: past it the card says there are more.
pub const DUE_LIMIT: usize = 20;

/// A section: its module is off (left out), its app didn't answer, or what it read.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "state", content = "value", rename_all = "lowercase")]
pub enum Part<T> {
    Off,
    Down,
    Ready(T),
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spent {
    pub currency: String,
    pub cents: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppTime {
    pub app: String,
    pub seconds: u64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub seconds: u64,
    pub apps: Vec<AppTime>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingDay {
    pub title: Option<String>,
    pub started_at_ms: u64,
    /// The open action items of the summary shown.
    pub pending: Vec<String>,
}

/// WordBook's words due for review, most overdue first.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Due {
    pub words: Vec<String>,
    /// `due_words` returned its maximum: there may be more.
    pub more: bool,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DaySummary {
    /// The evening hour has come: Home shows the card.
    pub shown: bool,
    pub money: Part<Vec<Spent>>,
    pub work: Part<Work>,
    pub meetings: Part<Vec<MeetingDay>>,
    pub words: Part<Due>,
}

/// The settings' hour, or the default one when it doesn't read as `HH:MM`.
pub fn evening(settings: &DaySummarySettings) -> NaiveTime {
    NaiveTime::parse_from_str(&settings.at, "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(&DaySummarySettings::default().at, "%H:%M"))
        .expect("the default hour reads")
}

/// Today's expenses per currency, from `movement_totals` filtered to `kind: expense` (`{ count, nets }`, the net
/// negative). A currency with nothing spent is left out.
pub fn spent(totals: &Value) -> Vec<Spent> {
    let nets = totals["nets"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    nets.iter()
        .filter_map(|net| {
            // HomeFund sends the sum as text, so a big one keeps every cent.
            let cents = match &net["netCents"] {
                Value::String(text) => text.parse::<i64>().ok()?,
                value => value.as_i64()?,
            };
            (cents != 0).then(|| Spent {
                currency: net["currency"].as_str().unwrap_or_default().to_string(),
                cents: cents.abs(),
            })
        })
        .collect()
}

/// `due_words`' answer (`{ words: [{ word, … }] }`).
pub fn due(answer: &Value) -> Due {
    let words: Vec<String> = answer["words"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|row| row["word"].as_str().map(str::to_string))
        .collect();
    Due {
        more: words.len() >= DUE_LIMIT,
        words,
    }
}

/// The day's time per app, with TimeLog's own rules (private windows and the exclusion list left out).
pub fn work(day: NaiveDate, events: &[ActivityEvent], skip: &Exclusions) -> Work {
    let payload = summary::payload("", &[(day, events.to_vec())], skip);
    let mut apps: Vec<AppTime> = payload["days"][0]["apps"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .map(|row| AppTime {
            app: row["app"].as_str().unwrap_or_default().to_string(),
            seconds: row["seconds"].as_u64().unwrap_or_default(),
        })
        .collect();
    let seconds = apps.iter().map(|app| app.seconds).sum();
    apps.truncate(TOP_APPS);
    Work { seconds, apps }
}

/// A meeting of today with the action items still open.
pub fn meeting_day(detail: &Detail) -> MeetingDay {
    let pending = detail
        .actions
        .iter()
        .enumerate()
        .filter(|(i, _)| {
            detail
                .action_progress
                .get(*i)
                .is_none_or(|p| p.state == ActionState::Open)
        })
        .map(|(_, action)| action.statement.clone())
        .collect();
    MeetingDay {
        title: detail.listed.title.clone(),
        started_at_ms: detail.listed.started_at_ms,
        pending,
    }
}

/// Once per day, from the evening hour on, never while a meeting records and only if the person keeps it on.
/// `true` when it was shown now.
pub fn notify(
    notices: &Notices,
    settings: &DaySummarySettings,
    now: NaiveDateTime,
    recording: bool,
    notification: impl FnOnce() -> Notification,
) -> bool {
    if !settings.notify || recording || now.time() < evening(settings) {
        return false;
    }
    notices.once(&format!("day_summary.{}", now.date()), notification())
}
