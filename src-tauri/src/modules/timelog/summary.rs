//! RF-23: the daily summary TimeLog takes, built from the events with `timelog-sync`'s contract (`timelog.py`:
//! `summarize*`, `_capped`, `payload`). Seconds per app, per (app, window title), per site and per page; never an
//! event, a query or anything private or excluded (RF-22, RNF-09).

use std::collections::HashMap;
use std::time::SystemTime;

use chrono::{DateTime, FixedOffset, NaiveDate, NaiveTime, Utc};
use serde_json::{Map, Value, json};

use super::event::{Activity, ActivityEvent, StudySession};
use super::rules::{self, Exclusions, MAX_TITLE};

/// What TimeLog takes in one upload.
pub const MAX_DAYS: usize = 31;
const MAX_APPS: usize = 500;
const MAX_SITES: usize = 500;
const MAX_WINDOWS: usize = 200;
const MAX_PAGES: usize = 300;
const MAX_NAME: usize = 120;
const MAX_DEVICE: usize = 80;
const MAX_SESSIONS: usize = 100;
const MAX_SESSION_ID: usize = 80;
const MAX_COURSE: usize = 200;
const DAY_SECONDS: u64 = 86_400;

/// TimeLog's days are calendar days in Bogotá (UTC−5, no daylight saving).
fn bogota() -> FixedOffset {
    FixedOffset::west_opt(5 * 3600).expect("valid offset")
}

pub fn day_of(at: SystemTime) -> NaiveDate {
    DateTime::<Utc>::from(at)
        .with_timezone(&bogota())
        .date_naive()
}

/// `[midnight, next midnight)` of `day` in Bogotá.
pub fn period_of(day: NaiveDate) -> (SystemTime, SystemTime) {
    let start = day
        .and_time(NaiveTime::MIN)
        .and_local_timezone(bogota())
        .single()
        .expect("a fixed offset has one midnight");
    (start.into(), (start + chrono::Duration::days(1)).into())
}

/// The upload body: `{ device, days: [{ day, apps, windows, sites, pages, study_sessions? }] }`. `study`: studyAid's
/// sessions, each on the day it started (RF-45).
pub fn payload(
    device: &str,
    days: &[(NaiveDate, Vec<ActivityEvent>)],
    study: &[StudySession],
    skip: &Exclusions,
) -> Value {
    let days: Vec<Value> = days
        .iter()
        .map(|(day, events)| {
            let mut summary = summarize_day(*day, events, skip);
            let sessions = study_of(*day, study);
            if !sessions.is_empty() {
                summary["study_sessions"] = sessions.into();
            }
            summary
        })
        .collect();
    json!({ "device": rules::printable(device, MAX_DEVICE), "days": days })
}

/// Seconds per key; each key is the row's fields in TimeLog's order.
#[derive(Default)]
struct Tally(HashMap<Vec<String>, f64>);

impl Tally {
    fn add(&mut self, key: Vec<String>, seconds: f64) {
        *self.0.entry(key).or_default() += seconds;
    }

    /// `_capped`: the longest `limit` rows in whole seconds; a day past 24 h (overlapping events) scaled down to
    /// it, and rows under a second dropped.
    fn rows(self, fields: &[&str], limit: usize) -> Vec<Value> {
        let mut rows: Vec<(Vec<String>, u64)> = self
            .0
            .into_iter()
            .filter(|(_, seconds)| *seconds >= 1.0)
            .map(|(key, seconds)| (key, seconds as u64))
            .collect();
        // Longest first; ties by the first field, then by the title (or the address when there is none).
        let tie = |key: &[String]| key[1..].iter().rev().find(|f| !f.is_empty()).cloned();
        rows.sort_by(|(a, sa), (b, sb)| {
            sb.cmp(sa)
                .then_with(|| a[0].cmp(&b[0]))
                .then_with(|| tie(a).cmp(&tie(b)))
        });
        rows.truncate(limit);
        let total: u64 = rows.iter().map(|(_, seconds)| seconds).sum();
        if total > DAY_SECONDS {
            let scale = DAY_SECONDS as f64 / total as f64;
            rows.iter_mut()
                .for_each(|(_, seconds)| *seconds = (*seconds as f64 * scale) as u64);
        }
        rows.into_iter()
            .filter(|(_, seconds)| *seconds >= 1)
            .map(|(key, seconds)| {
                let mut row: Map<String, Value> = fields
                    .iter()
                    .zip(key)
                    .map(|(field, value)| (field.to_string(), value.into()))
                    .collect();
                row.insert("seconds".into(), seconds.into());
                row.into()
            })
            .collect()
    }
}

fn summarize_day(day: NaiveDate, events: &[ActivityEvent], skip: &Exclusions) -> Value {
    let (from, to) = period_of(day);
    let [mut apps, mut windows, mut sites, mut pages] = <[Tally; 4]>::default();
    for event in events {
        let Activity::Window { app, title, url } = &event.activity else {
            continue; // away time counts nowhere
        };
        let (start, end) = (event.start.max(from), event.end.min(to));
        let Ok(seconds) = end.duration_since(start).map(|d| d.as_secs_f64()) else {
            continue;
        };
        let app = rules::printable(app, MAX_NAME);
        if app.is_empty() || skip.matches(&app) {
            continue;
        }
        let title = rules::printable(title, MAX_TITLE);
        apps.add(vec![app.clone()], seconds);
        if !rules::is_browser(&app) && !title.is_empty() && !rules::is_private(&title) {
            windows.add(vec![app, title.clone()], seconds);
        }
        // A browser's page: its site, and the page with its title (a private one never).
        if let Some((host, address)) = url.as_deref().and_then(rules::page_of)
            && !skip.matches(&host)
        {
            sites.add(vec![host.clone()], seconds);
            if !rules::is_private(&title) {
                pages.add(vec![host, address, title], seconds);
            }
        }
    }
    json!({
        "day": day.format("%Y-%m-%d").to_string(),
        "apps": apps.rows(&["app"], MAX_APPS),
        "windows": windows.rows(&["app", "title"], MAX_WINDOWS),
        "sites": sites.rows(&["host"], MAX_SITES),
        "pages": pages.rows(&["host", "url", "title"], MAX_PAGES),
    })
}

/// RF-45: the day's sessions with their course and time only. TimeLog keeps one per id, so a day sent again never
/// counts one twice.
fn study_of(day: NaiveDate, study: &[StudySession]) -> Vec<Value> {
    let iso = |at: SystemTime| {
        DateTime::<Utc>::from(at)
            .format("%Y-%m-%dT%H:%M:%SZ")
            .to_string()
    };
    study
        .iter()
        .filter(|session| day_of(session.start) == day)
        .map(|session| (session, rules::printable(&session.course, MAX_COURSE)))
        .filter(|(session, course)| {
            session.seconds >= 1 && !course.is_empty() && session.start <= session.end
        })
        .take(MAX_SESSIONS)
        .map(|(session, course)| {
            json!({
                "session": rules::printable(&session.id, MAX_SESSION_ID),
                "course": course,
                "first": iso(session.start),
                "last": iso(session.end),
                "seconds": session.seconds.min(DAY_SECONDS),
            })
        })
        .collect()
}
