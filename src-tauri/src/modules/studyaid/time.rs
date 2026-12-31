//! The student's active time in each exercise: counted here from what the page reports, and sent every 30 s.

use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager};
use tokio::sync::mpsc;
use tokio::time::timeout;

use super::active_time::{Moment, Times};
use super::saves::account;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::{Backend, StudyAidError};
use crate::main_window::LABEL;
use crate::ports::PortError;

/// To the window, an `ActiveTime`, when it starts, stops, or the server answers another total.
pub const CHANGED: &str = "studyaid-active-time";
const FLUSH: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveTime {
    pub exercise_id: String,
    /// Up to `since`.
    pub seconds: u64,
    /// Unix ms: running from then on; `None` while the student is away.
    pub since: Option<u64>,
}

/// Needs the store: what an earlier run left unsent is sent.
pub fn setup(app: &App) {
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let (tell, mut told) = mpsc::unbounded_channel();
    let handle = app.handle().clone();
    let who = move || account(&handle);
    let times = Arc::new(Times::new(store, backend, who, Moment::now, tell));
    app.manage(times.clone());
    tauri::async_runtime::spawn(times.run());
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        while let Some(time) = told.recv().await {
            if let Err(e) = handle.emit_to(LABEL, CHANGED, &time) {
                log::warn!("studyAid's active time not told to the window: {e}");
            }
        }
    });
}

fn times(app: &AppHandle) -> Result<Arc<Times>, StudyAidError> {
    let times = app.try_state::<Arc<Times>>();
    Ok(times.ok_or(StudyAidError::Failed)?.inner().clone())
}

/// The link is back, or the account is another.
pub fn back(app: &AppHandle) {
    if let Ok(times) = times(app) {
        times.back();
    }
}

/// The student is at the exercise now. `recorded`: the seconds the page knows the server has.
pub fn active(app: &AppHandle, exercise: &str, recorded: u64) -> Result<(), StudyAidError> {
    times(app)?.active(exercise, recorded)
}

pub fn away(app: &AppHandle, exercise: &str) -> Result<(), StudyAidError> {
    times(app)?.away(Some(exercise));
    Ok(())
}

/// Sends the seconds of an exercise not sent yet, after its files. What doesn't get there in `FLUSH` goes later.
pub async fn flush(app: &AppHandle, exercise: &str) {
    if let Ok(times) = times(app) {
        let _ = timeout(FLUSH, times.flush(exercise)).await;
    }
}

pub fn forget(app: &AppHandle, account: &str) -> Result<(), PortError> {
    (app.try_state::<Arc<Times>>()).map_or(Ok(()), |times| times.forget(account))
}

/// Away from whatever exercise it was at.
pub fn page_gone(app: &AppHandle) {
    if let Ok(times) = times(app) {
        times.away(None);
    }
}
