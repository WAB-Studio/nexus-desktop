//! The Sync view (RF-39): one row per background job of a module that is on, from what each runtime reports.

use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

use super::modules::Registry;
use crate::adapters::google::Gmail;
use crate::core::background::{BackgroundJobs, JOBS, Job, JobStatus};
use crate::modules::meetings::runtime::MeetingsState;
use crate::modules::meetings::state::MeetingState;
use crate::modules::{backup, homefund, meetings, studyaid, timelog};
use crate::ports::meeting_store::MeetingStore;

#[tauri::command(async)]
pub fn sync_jobs(app: AppHandle) -> Vec<JobStatus> {
    list(&app)
}

/// "Retry now": the job stops waiting and tries again. Answers once the try ends, with the job's row, or `None` if
/// it didn't end in time.
#[tauri::command]
pub async fn retry_sync(app: AppHandle, job: Job) -> Option<JobStatus> {
    log::info!("sync {job:?}: Retry now pressed");
    let ended = app.state::<BackgroundJobs>().retry_and_wait(job).await;
    ended
        .then(|| list(&app).into_iter().find(|status| status.job == job))
        .flatten()
}

/// Also `read_state`'s `sync` in the test MCP.
pub fn list<R: Runtime>(app: &AppHandle<R>) -> Vec<JobStatus> {
    let (Some(jobs), Some(registry)) = (
        app.try_state::<BackgroundJobs>(),
        app.try_state::<Registry>(),
    ) else {
        return Vec::new();
    };
    let on = |module: &str| registry.read().unwrap().enabled_module(module).is_ok();
    JOBS.into_iter()
        .filter_map(|job| {
            let pending = match job {
                Job::Timelog if on(timelog::ID) => 0,
                Job::Meetings if on(meetings::ID) => processing(app) + notes_waiting(app),
                Job::Gmail if on(homefund::ID) && gmail_connected(app) => 0,
                Job::Backup if backup::runtime::ready(app) => 0,
                Job::Studyaid if on(studyaid::ID) => studyaid::worker::under_way(app)
                    .iter()
                    .filter(|f| f.background)
                    .count(),
                _ => return None,
            };
            Some(jobs.status(job, pending))
        })
        .collect()
}

fn processing<R: Runtime>(app: &AppHandle<R>) -> usize {
    let Some(state) = app.try_state::<MeetingsState>() else {
        return 0;
    };
    let sessions = state.lock().unwrap_or_else(|e| e.into_inner());
    sessions
        .sessions()
        .iter()
        .filter(|s| matches!(s.state, MeetingState::Processing { .. }))
        .count()
}

/// R4-02: note edits Nodex didn't answer, waiting to be sent.
fn notes_waiting<R: Runtime>(app: &AppHandle<R>) -> usize {
    app.try_state::<Arc<dyn MeetingStore>>()
        .and_then(|store| store.notes_waiting().ok())
        .map_or(0, |waiting| waiting.len())
}

fn gmail_connected<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<Gmail>().is_some_and(|gmail| {
        gmail
            .addresses()
            .is_ok_and(|addresses| !addresses.is_empty())
    })
}
