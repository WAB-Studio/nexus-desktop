//! RF-30, by Wilson's decision: with "ask me first" (Settings › Meetings › Summaries) nothing is paid
//! for until the person approves Deepgram's estimated cost; with "automatic" (the default) processing
//! goes on at once. R4-18: a recording shorter than `SHORT_MS` always asks first, as it is most likely a slip.

use std::sync::{Arc, PoisonError};

use tauri::{AppHandle, Manager};

use super::manifest;
use super::processing::Job;
use super::recorder::Channel;
use super::runtime::MeetingsState;
use super::transcript;
use crate::core::settings::AfterMeeting;
use crate::ports::meeting_store::MeetingStore;
use crate::settings::SettingsState;

/// Under this (pauses left out) a recording is processed only once the person says so; under 5 s it was discarded
/// on stop.
pub const SHORT_MS: u64 = 30_000;

/// `false`: the group waits for approval (`Meetings::hold`) and isn't processed now.
pub fn may_pay(app: &AppHandle, jobs: &[Job]) -> bool {
    let ask = app.try_state::<SettingsState>().is_some_and(|s| {
        matches!(
            s.get().meetings.after_meeting,
            AfterMeeting::Ask | AfterMeeting::Nothing
        )
    });
    let asks = |job: &Job| ask || manifest::length(&job.manifest) < SHORT_MS;
    if !jobs.iter().any(asks) {
        return true;
    }
    let store = app.state::<Arc<dyn MeetingStore>>();
    let state = app.state::<MeetingsState>();
    let mut meetings = state.lock().unwrap_or_else(PoisonError::into_inner);
    let unpaid = jobs.iter().any(|job| {
        asks(job) && !meetings.is_approved(job.manifest.id) && !paid(store.inner().as_ref(), job)
    });
    if unpaid {
        meetings.hold(jobs.iter().map(|job| job.manifest.id).collect());
    }
    !unpaid
}

/// Transcribed already, or both of Deepgram's answers kept: nothing left to pay.
fn paid(store: &dyn MeetingStore, job: &Job) -> bool {
    store.is_transcribed(job.manifest.id).unwrap_or(false)
        || [Channel::App, Channel::Mic]
            .into_iter()
            .all(|channel| transcript::cache(&job.dir, channel).exists())
}
