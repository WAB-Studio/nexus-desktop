//! R4-02 (RF-32, RF-39): a new summary whose note edit Nodex didn't answer is not lost. The edit waits in the
//! meetings store and this background job sends it once Nodex answers, as the note of the meeting's current
//! summary; the Sync view counts it under Meetings, and "Retry now" wakes it.

use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use super::manifest;
use super::renote::{self, NotePorts, Renoted};
use super::runtime::{HISTORY_CHANGED, Root};
use crate::commands::modules::Registry;
use crate::core::background::{BackgroundJobs, Job};
use crate::core::outbox::Outbox;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, Store};
use crate::settings::SettingsState;
use crate::testing;

const FIRST_RETRY: Duration = Duration::from_secs(30);
const MAX_RETRY: Duration = Duration::from_secs(30 * 60);
/// With nothing waiting it still looks now and then; a new wait wakes it at once.
const IDLE: Duration = Duration::from_secs(10 * 60);

/// Meetings settings › Summaries › Nodex's "Sync to Nodex" (RF-32); on unless turned off.
pub fn on(app: &AppHandle) -> bool {
    app.try_state::<SettingsState>()
        .is_none_or(|s| s.get().meetings.sync_nodex)
}

/// The note as the meeting shows it now; when Nodex doesn't answer, it waits for this job instead of failing.
pub async fn follow(app: &AppHandle, id: Uuid) -> Result<Renoted, PortError> {
    if !on(app) {
        return Ok(Renoted::Off);
    }
    match replace(app, id).await {
        Err(PortError::Unavailable(why)) => {
            log::info!("meeting {id}: its note waits for Nodex: {why}");
            app.state::<Arc<dyn MeetingStore>>().note_waits(id, true)?;
            app.state::<BackgroundJobs>().retry_now(Job::Meetings);
            Ok(Renoted::Waiting)
        }
        done => done,
    }
}

/// Runs for the app's life, from the meetings' setup.
pub async fn run(app: AppHandle) {
    let mut delay = FIRST_RETRY;
    log::info!("meetings: waiting notes watch started");
    loop {
        let background = app.state::<BackgroundJobs>();
        let store = app.state::<Arc<dyn MeetingStore>>();
        let waiting = store.notes_waiting().unwrap_or_else(|e| {
            log::warn!("notes waiting for Nodex not read: {e}");
            Vec::new()
        });
        // Turned off: what waited is dropped, never sent later.
        if !on(&app) {
            for id in &waiting {
                if let Err(e) = store.note_waits(*id, false) {
                    log::warn!("meeting {id}: its note still marked waiting: {e}");
                }
            }
            if !waiting.is_empty() {
                // An emit fails only while the app closes: nothing is left to tell.
                let _ = app.emit(HISTORY_CHANGED, ());
            }
            background.wait(Job::Meetings, IDLE).await;
            continue;
        }
        if waiting.is_empty() {
            delay = FIRST_RETRY;
            background.wait(Job::Meetings, IDLE).await;
            continue;
        }
        // During a test run only its own meetings go on, to the fakes; outside it, only the real ones.
        let gate = background.gate().await;
        let root = &app.state::<Root>().inner().0;
        let mut failure = None;
        for id in waiting {
            let test =
                manifest::read(&root.join(id.to_string())).is_ok_and(|m| testing::recorded(&m));
            if *gate != test {
                continue;
            }
            match replace(&app, id).await {
                // Signed out: the note waits for the next sign-in instead of being dropped.
                Err(e @ (PortError::Unavailable(_) | PortError::SignInRequired(_))) => {
                    failure = Some(e);
                    break;
                }
                done => {
                    if let Err(e) = &done {
                        log::warn!("meeting {id}: its waiting note not sent: {e}");
                    }
                    match store.note_waits(id, false) {
                        // The open meeting's Nodex card stops saying it waits (R5-25).
                        Ok(()) => {
                            // An emit fails only while the app closes: nothing is left to tell.
                            let _ = app.emit(HISTORY_CHANGED, ());
                        }
                        Err(e) => log::warn!("meeting {id}: its note still marked waiting: {e}"),
                    }
                }
            }
        }
        drop(gate);
        match failure {
            None => {
                background.attempted_with(Job::Meetings, None, None);
                delay = FIRST_RETRY;
                background.wait(Job::Meetings, FIRST_RETRY).await;
            }
            Some(e) => {
                background.attempted_with(Job::Meetings, Some(&e), Some(delay));
                background.wait(Job::Meetings, delay).await;
                delay = (delay * 2).min(MAX_RETRY);
            }
        }
    }
}

/// The note as the meeting shows it now.
pub async fn replace(app: &AppHandle, id: Uuid) -> Result<Renoted, PortError> {
    let sent = app.state::<Arc<dyn Store>>().history().await?;
    let store = app.state::<Arc<dyn MeetingStore>>();
    let outbox = app.state::<Arc<Outbox>>();
    let ports = NotePorts {
        store: store.inner().as_ref(),
        registry: app.state::<Registry>().inner(),
        outbox: outbox.as_ref(),
        sent: &sent,
        library: app.state::<Arc<dyn MeetingLibrary>>().inner().as_ref(),
    };
    renote::replace(&app.state::<Root>().0, id, &ports).await
}
