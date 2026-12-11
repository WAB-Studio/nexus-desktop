//! RF-45 wiring: studyAid's sessions are read when it starts, every `sessions::INTERVAL` while it runs and before it
//! stops; finished ones go to TimeLog then, and unsent ones are tried again on the same interval. Paused during a
//! test run, whose TimeLog is a fake one, and while TimeLog is off.

use std::sync::{Arc, PoisonError};
use std::time::SystemTime;

use reqwest::Client;
use tauri::{App, AppHandle, Manager, Url};
use tokio::sync::Mutex;

use super::{server, sessions};
use crate::adapters::store::SqlCipherStore;
use crate::commands::modules::Registry;
use crate::core::background::BackgroundJobs;
use crate::core::outbox::Outbox;
use crate::modules::timelog;

/// One send at a time: studyAid starting and the interval can both sync at once, and each would walk the same unsent
/// sessions (the outbox never sends one twice, but the second walk is wasted and its count wrong).
static SENDING: Mutex<()> = Mutex::const_new(());

pub fn setup(app: &App) {
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(sessions::INTERVAL).await;
            match server::api(&app).await {
                Some((web, key)) => sync(&app, &web, &key).await,
                None => send(&app).await,
            }
        }
    });
}

/// Reads studyAid's sessions at `web`, then sends the finished ones.
pub async fn sync(app: &AppHandle, web: &Url, key: &str) {
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    match sessions::read(&Client::new(), web, key, store.as_ref(), SystemTime::now()).await {
        Ok(0) => {}
        Ok(changed) => log::info!("studyAid: {changed} study session(s) read"),
        Err(e) => log::warn!("studyAid sessions not read: {e}"),
    }
    send(app).await;
}

async fn send(app: &AppHandle) {
    let Ok(_sending) = SENDING.try_lock() else {
        return;
    };
    let enabled = app.try_state::<Registry>().is_some_and(|r| {
        r.read()
            .unwrap_or_else(PoisonError::into_inner)
            .enabled_module(timelog::ID)
            .is_ok()
    });
    let (Some(outbox), Some(jobs)) = (
        app.try_state::<Arc<Outbox>>(),
        app.try_state::<BackgroundJobs>(),
    ) else {
        return;
    };
    let gate = jobs.gate().await;
    if !enabled || *gate {
        return;
    }
    let store = app.state::<Arc<SqlCipherStore>>().inner().clone();
    match sessions::send(&outbox, store.as_ref()).await {
        Ok(0) => {}
        Ok(sent) => log::info!("TimeLog: {sent} study block(s) logged"),
        Err(e) => log::info!("study blocks wait for TimeLog: {e}"),
    }
}
