//! RF-45 wiring: studyAid's sessions are read when there is a server to ask, every `sessions::INTERVAL` from then on and
//! when Nexus's window closes; finished ones go to TimeLog then, and unsent ones are tried again on the same interval.
//! Paused during a test run, whose studyAid and TimeLog are fake ones.

use std::sync::Arc;
use std::time::SystemTime;

use tauri::{App, AppHandle, Manager};
use tokio::sync::Mutex;

use super::{goals, runtime, sessions};
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::Backend;
use crate::core::background::BackgroundJobs;
use crate::core::outbox::Outbox;
use crate::modules::timelog;

/// One sync at a time: the interval and the window closing can both ask at once, and each would walk the same unsent
/// sessions (the outbox never sends one twice, but the second walk is wasted and its count wrong).
static SYNCING: Mutex<()> = Mutex::const_new(());

pub fn setup(app: &App) {
    let app = app.handle().clone();
    let mut server = runtime::watch(&app);
    // What was studied on another PC, or while Nexus was closed.
    server.mark_changed();
    tauri::async_runtime::spawn(async move {
        log::info!("studyAid: study time watch started");
        loop {
            tokio::select! {
                () = tokio::time::sleep(sessions::INTERVAL) => {}
                changed = server.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    goals::refresh(&app).await;
                }
            }
            sync(&app).await;
        }
    });
}

/// Reads studyAid's sessions, then sends the finished ones.
pub async fn sync(app: &AppHandle) {
    let Ok(_syncing) = SYNCING.try_lock() else {
        return;
    };
    let jobs = app.state::<BackgroundJobs>();
    let paused = jobs.gate().await;
    if *paused {
        return;
    }
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    if runtime::ready(app) {
        let backend = app.state::<Arc<Backend>>().inner().clone();
        match sessions::read(&backend, store.as_ref(), SystemTime::now()).await {
            Ok(0) => {}
            Ok(changed) => log::info!("studyAid: {changed} study session(s) read"),
            Err(e) => log::warn!("studyAid sessions not read: {e}"),
        }
    }
    let Some(outbox) = app.try_state::<Arc<Outbox>>() else {
        return;
    };
    if !timelog::runtime::enabled(app) {
        return;
    }
    match sessions::send(&outbox, store.as_ref()).await {
        Ok(0) => {}
        Ok(sent) => log::info!("TimeLog: {sent} study block(s) logged"),
        Err(e) => log::info!("study blocks wait for TimeLog: {e}"),
    }
}
