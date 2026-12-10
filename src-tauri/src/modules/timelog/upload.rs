//! RF-23: which days go up and when, like `timelog-sync`'s `aw-timelog` module: every hour, and five minutes
//! after a failed try. TimeLog replaces a day whole, so sending a day again is harmless; a day is done once it
//! was sent after it ended. The events stay in the store, so a day missed while offline goes up on the next try.
//! studyAid's sessions (RF-45) ride on their day: a new or grown session reopens it (`ActivityStore::save_study`).

use std::path::Path;
use std::time::{Duration, SystemTime};

use chrono::{Days, NaiveDate};
use serde_json::Value;

use super::event::{Activity, ActivityEvent};
use super::rules::Exclusions;
use super::summary::{self, MAX_DAYS, day_of, period_of};
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

pub const INTERVAL: Duration = Duration::from_secs(60 * 60);
pub const RETRY: Duration = Duration::from_secs(5 * 60);

/// The day the installer turned the old uploader off: the first line of `migration.log`, which the NSIS hook
/// (`src-tauri/installer/migration.nsh`) writes in the app's data folder. `None` if it never ran.
pub fn replaced_until(migration_log: &Path) -> Option<NaiveDate> {
    let log = std::fs::read_to_string(migration_log).ok()?;
    NaiveDate::parse_from_str(log.lines().next()?.trim(), "%Y-%m-%d").ok()
}

/// Days of the last `MAX_DAYS` with recorded time that TimeLog doesn't have whole yet, oldest first, each with
/// its events. A day with nothing recorded is never sent, so it can't overwrite what ActivityWatch uploaded;
/// neither is any day up to `replaced_until`: the old uploader sent those under the same device name, and
/// Nexus has at most part of them, which would replace the whole day in TimeLog.
pub fn pending(
    store: &dyn ActivityStore,
    now: SystemTime,
    replaced_until: Option<NaiveDate>,
) -> Result<Vec<(NaiveDate, Vec<ActivityEvent>)>, PortError> {
    let today = day_of(now);
    let mut first = today - Days::new(MAX_DAYS as u64 - 1);
    if let Some(day) = replaced_until {
        first = first.max(day + Days::new(1));
    }
    let uploads = store.uploads_since(first)?;
    let open: Vec<_> = first
        .iter_days()
        .take_while(|day| *day <= today)
        // An upload "after" the day ended but later than now was made with the clock ahead (set right since): that
        // day may not have been whole, and sending it again is harmless.
        .filter(|day| {
            uploads
                .get(day)
                .is_none_or(|at| *at < period_of(*day).1 || *at > now)
        })
        .collect();
    let Some(oldest) = open.first() else {
        return Ok(Vec::new());
    };
    let events = store.between(period_of(*oldest).0, now)?;
    let studied: Vec<_> = store
        .study_between(period_of(*oldest).0, now)?
        .iter()
        .map(|session| day_of(session.start))
        .collect();
    Ok(open
        .into_iter()
        .map(|day| {
            let (from, to) = period_of(day);
            let inside = events.iter().filter(|e| {
                matches!(e.activity, Activity::Window { .. }) && e.end > from && e.start < to
            });
            (day, inside.cloned().collect::<Vec<_>>())
        })
        .filter(|(day, events)| !events.is_empty() || studied.contains(day))
        .collect())
}

/// Builds the pending days' summary, hands it to `send` and records them as uploaded. Returns how many days
/// went up. When TimeLog refuses the batch, each day goes on its own, so one day it refuses doesn't hold back the
/// others forever; the refused one stays pending and the error comes back.
pub async fn upload<F>(
    store: &dyn ActivityStore,
    skip: &Exclusions,
    device: &str,
    now: SystemTime,
    replaced_until: Option<NaiveDate>,
    send: impl Fn(Value) -> F,
) -> Result<usize, PortError>
where
    F: Future<Output = Result<(), PortError>>,
{
    let days = pending(store, now, replaced_until)?;
    let Some((oldest, _)) = days.first() else {
        return Ok(0);
    };
    let study = store.study_between(period_of(*oldest).0, now)?;
    match send(summary::payload(device, &days, &study, skip)).await {
        Ok(()) => {
            let sent: Vec<_> = days.iter().map(|(day, _)| *day).collect();
            store.mark_uploaded(&sent, now)?;
            Ok(sent.len())
        }
        Err(PortError::Failed(refused)) if days.len() > 1 => {
            let mut sent = 0;
            for day in days.chunks(1) {
                match send(summary::payload(device, day, &study, skip)).await {
                    Ok(()) => {
                        store.mark_uploaded(&[day[0].0], now)?;
                        sent += 1;
                    }
                    Err(PortError::Failed(e)) => log::warn!("TimeLog refused {}: {e}", day[0].0),
                    Err(e) => return Err(e),
                }
            }
            match sent == days.len() {
                true => Ok(sent),
                false => Err(PortError::Failed(refused)),
            }
        }
        Err(e) => Err(e),
    }
}
