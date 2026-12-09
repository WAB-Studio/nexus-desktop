//! RF-23: which days go up and when, like `timelog-sync`'s `aw-timelog` module: every hour, and five minutes
//! after a failed try. TimeLog replaces a day whole, so sending a day again is harmless; a day is done once it
//! was sent after it ended. The events stay in the store, so a day missed while offline goes up on the next try.

use std::time::{Duration, SystemTime};

use chrono::Days;
use serde_json::Value;

use super::event::{Activity, ActivityEvent};
use super::rules::Exclusions;
use super::summary::{self, MAX_DAYS, day_of, period_of};
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

pub const INTERVAL: Duration = Duration::from_secs(60 * 60);
pub const RETRY: Duration = Duration::from_secs(5 * 60);

/// Days of the last `MAX_DAYS` with recorded time that TimeLog doesn't have whole yet, oldest first, each with
/// its events. A day with nothing recorded is never sent, so it can't overwrite what ActivityWatch uploaded.
pub fn pending(
    store: &dyn ActivityStore,
    now: SystemTime,
) -> Result<Vec<(chrono::NaiveDate, Vec<ActivityEvent>)>, PortError> {
    let today = day_of(now);
    let first = today - Days::new(MAX_DAYS as u64 - 1);
    let uploads = store.uploads_since(first)?;
    let open: Vec<_> = first
        .iter_days()
        .take_while(|day| *day <= today)
        .filter(|day| uploads.get(day).is_none_or(|at| *at < period_of(*day).1))
        .collect();
    let Some(oldest) = open.first() else {
        return Ok(Vec::new());
    };
    let events = store.between(period_of(*oldest).0, now)?;
    Ok(open
        .into_iter()
        .map(|day| {
            let (from, to) = period_of(day);
            let inside = events.iter().filter(|e| {
                matches!(e.activity, Activity::Window { .. }) && e.end > from && e.start < to
            });
            (day, inside.cloned().collect::<Vec<_>>())
        })
        .filter(|(_, events)| !events.is_empty())
        .collect())
}

/// Builds the pending days' summary, hands it to `send` and records them as uploaded. Returns how many days
/// went up.
pub async fn upload<F>(
    store: &dyn ActivityStore,
    skip: &Exclusions,
    device: &str,
    now: SystemTime,
    send: impl FnOnce(Value) -> F,
) -> Result<usize, PortError>
where
    F: Future<Output = Result<(), PortError>>,
{
    let days = pending(store, now)?;
    if days.is_empty() {
        return Ok(0);
    }
    send(summary::payload(device, &days, skip)).await?;
    let sent: Vec<_> = days.iter().map(|(day, _)| *day).collect();
    store.mark_uploaded(&sent, now)?;
    Ok(sent.len())
}
