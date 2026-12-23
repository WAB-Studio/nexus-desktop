//! RF-60: the week as studyAid plans it, read from its server (`GET /api/weekly`, `/api/focus/budget`,
//! `/api/exercises`, `/api/cards/due`) and kept in the store, so the reminder and Settings have it while the server
//! can't be reached. Hours studied come from the sessions Nexus already keeps (RF-45).

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

use super::runtime;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::Backend;
use crate::core::background::BackgroundJobs;
use crate::modules::timelog::summary::{day_of, period_of};
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

/// What studyAid said of the week when it was last read.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyGoals {
    /// `YYYY-MM-DD`, the Monday whose closes `tracks` count.
    pub week_start: String,
    /// The tracks in focus, in studyAid's priority order.
    pub tracks: Vec<Track>,
    /// Hours a week the person set in studyAid; none: the goal is the tracks' exercises.
    pub study_hours: Option<f64>,
    /// Cards due for review today.
    pub reviews: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Track {
    pub name: String,
    /// Exercises closed this week, against `target`.
    pub done: u32,
    pub target: u32,
    /// Open exercises waiting in it.
    pub open: u32,
}

/// This week against its goal: in hours when the person set them in studyAid, else in exercises.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub done: f64,
    pub target: f64,
    pub hours: bool,
}

impl StudyGoals {
    /// None: studyAid has no goal for the week (no hours and no track in focus).
    pub fn progress(&self, studied: Duration, today: NaiveDate) -> Option<Progress> {
        match self.study_hours {
            Some(hours) if hours > 0.0 => Some(Progress {
                done: studied.as_secs_f64() / 3600.0,
                target: hours,
                hours: true,
            }),
            _ if self.tracks.is_empty() => None,
            // Read in an earlier week: its closes don't count for this one.
            _ if self.week_start != monday(today).to_string() => Some(Progress {
                done: 0.0,
                target: self.tracks.iter().map(|t| f64::from(t.target)).sum(),
                hours: false,
            }),
            // Extra closes in one track don't make up for another.
            _ => Some(Progress {
                done: self
                    .tracks
                    .iter()
                    .map(|t| f64::from(t.done.min(t.target)))
                    .sum(),
                target: self.tracks.iter().map(|t| f64::from(t.target)).sum(),
                hours: false,
            }),
        }
    }

    /// The track with the most open exercises.
    pub fn most_pending(&self) -> Option<&Track> {
        self.tracks.iter().max_by_key(|t| t.open)
    }
}

pub fn monday(day: NaiveDate) -> NaiveDate {
    day - chrono::Days::new(day.weekday().num_days_from_monday().into())
}

/// Seconds of studyAid sessions since this week's Monday (Bogotá, like TimeLog's days).
pub fn studied_this_week(store: &dyn ActivityStore, now: SystemTime) -> Duration {
    let (from, _) = period_of(monday(day_of(now)));
    Duration::from_secs(store.study_seconds_since(from).unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Weekly {
    week_start: String,
    tracks: Vec<WeeklyTrack>,
}

#[derive(Deserialize)]
struct WeeklyTrack {
    track: String,
    name: String,
    done: u32,
    target: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Budget {
    study_hours: Option<f64>,
}

#[derive(Deserialize)]
struct Exercises {
    open: Vec<OpenExercise>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenExercise {
    track: String,
    /// Not null: its track is out of focus, so it isn't the week's work.
    on_hold: Value,
}

#[derive(Deserialize)]
struct Cards {
    due: u32,
}

/// Reads the week from studyAid and keeps it.
pub async fn read(backend: &Backend, store: &dyn ActivityStore) -> Result<StudyGoals, PortError> {
    let weekly: Weekly = backend.read("/api/weekly").await?;
    let budget: Budget = backend.read("/api/focus/budget").await?;
    let exercises: Exercises = backend.read("/api/exercises").await?;
    let cards: Cards = backend.read("/api/cards/due").await?;
    let mut open = HashMap::<String, u32>::new();
    for exercise in exercises.open.iter().filter(|e| e.on_hold.is_null()) {
        *open.entry(exercise.track.clone()).or_default() += 1;
    }
    let goals = StudyGoals {
        week_start: weekly.week_start,
        tracks: weekly
            .tracks
            .into_iter()
            .map(|t| Track {
                open: open.get(&t.track).copied().unwrap_or_default(),
                name: t.name,
                done: t.done,
                target: t.target,
            })
            .collect(),
        study_hours: budget.study_hours,
        reviews: cards.due,
    };
    store.save_study_goals(&goals)?;
    Ok(goals)
}

/// Settings' line: this week against the goal and what waits.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    /// None: studyAid has no goal for the week.
    pub progress: Option<Progress>,
    /// Open exercises in the tracks in focus.
    pub pending: u32,
    pub reviews: u32,
}

/// Read again if the server answers, else as last read; none before studyAid was ever read.
pub async fn summary(app: &AppHandle) -> Option<Summary> {
    refresh(app).await;
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    let goals = store.study_goals().ok().flatten()?;
    let now = SystemTime::now();
    Some(Summary {
        progress: goals.progress(studied_this_week(store.as_ref(), now), day_of(now)),
        pending: goals.tracks.iter().map(|t| t.open).sum(),
        reviews: goals.reviews,
    })
}

/// Reads the week again; when it can't, what was kept stays. Not in a test run, whose server is a fake one.
pub async fn refresh(app: &AppHandle) {
    let jobs = app.state::<BackgroundJobs>();
    let paused = jobs.gate().await;
    if *paused || !runtime::ready(app) {
        return;
    }
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    if let Err(e) = read(&backend, store.as_ref()).await {
        log::info!("studyAid goals not read: {e}");
    }
}
