//! What a test run sees and waits for in studyAid's module (RNF-07).

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime};
use tokio::time::{Instant, sleep};

use crate::modules::studyaid::flows::Flows;
use crate::modules::studyaid::news::News;
use crate::modules::studyaid::unsent::Saves;

const LOOK: Duration = Duration::from_millis(100);

/// Its link, the flows that run and the files its server does not have.
pub fn state<R: Runtime>(app: &AppHandle<R>) -> Value {
    let link = app.try_state::<Arc<News>>().map(|news| news.link());
    let flows = app.try_state::<Arc<Flows>>().map(|flows| flows.running());
    let unsent = app.try_state::<Arc<Saves>>();
    let unsent = unsent.and_then(|saves| saves.unsaved().ok());
    json!({ "link": link, "flows": flows, "unsentFiles": unsent })
}

/// Until nothing the student asked for runs and their files are sent, or `wait` passes; then its state.
pub async fn settled<R: Runtime>(app: &AppHandle<R>, wait: Duration) -> Value {
    let until = Instant::now() + wait;
    let busy = || {
        let flows = app.try_state::<Arc<Flows>>();
        let asked = flows.is_some_and(|flows| flows.under_way().iter().any(|f| !f.background));
        let saves = app.try_state::<Arc<Saves>>();
        asked || saves.is_some_and(|saves| saves.unsaved().is_ok_and(|files| !files.is_empty()))
    };
    while busy() && Instant::now() < until {
        sleep(LOOK).await;
    }
    state(app)
}

/// Another scenario: its link is tried again now, also one that waited for an update or another account.
pub fn look_again<R: Runtime>(app: &AppHandle<R>) {
    let Some(news) = app.try_state::<Arc<News>>() else {
        return;
    };
    let news = news.inner().clone();
    tauri::async_runtime::spawn(async move { news.reconnect().await });
}
