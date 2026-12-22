//! The student's active time in each exercise: counted here from what the page reports, and sent every 30 s.

use serde::Serialize;
use tauri::{App, AppHandle};

use crate::adapters::studyaid::StudyAidError;

/// To the window, an `ActiveTime`, when it starts, stops, or the server answers another total.
pub const CHANGED: &str = "studyaid-active-time";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveTime {
    pub exercise_id: String,
    /// Up to `since`.
    pub seconds: u64,
    /// Unix ms: running from then on; `None` while the student is away.
    pub since: Option<u64>,
}

pub fn setup(_app: &App) {}

/// The student is at the exercise now. `recorded`: the seconds the page knows the server has.
pub fn active(_app: &AppHandle, _exercise: &str, _recorded: u64) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

pub fn away(_app: &AppHandle, _exercise: &str) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// Sends the seconds of an exercise not sent yet, after its files.
pub async fn flush(_app: &AppHandle, _exercise: &str) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// Away from whatever exercise it was at.
pub fn page_gone(_app: &AppHandle) {}
