//! What a test run sees and waits for in studyAid's module (RNF-07).

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime};
use tokio::time::{Instant, sleep};

use crate::adapters::studyaid::Backend;
use crate::modules::studyaid::news::News;
use crate::modules::studyaid::unsent::Saves;

const LOOK: Duration = Duration::from_millis(100);

/// Its link, the flows that run on its server and the files it does not have.
pub async fn state<R: Runtime>(app: &AppHandle<R>) -> Value {
    let link = app.try_state::<Arc<News>>().map(|news| news.link());
    let flows = flows(app).await;
    let unsent = app.try_state::<Arc<Saves>>();
    let unsent = unsent.and_then(|saves| saves.unsaved().ok());
    json!({ "link": link, "flows": flows, "unsentFiles": unsent })
}

/// Null while the server does not answer.
async fn flows<R: Runtime>(app: &AppHandle<R>) -> Value {
    let Some(backend) = app.try_state::<Arc<Backend>>() else {
        return Value::Null;
    };
    backend.read("/api/flows").await.unwrap_or_default()
}

/// Until nothing the student asked for runs and their files are sent, or `wait` passes; then its state.
pub async fn settled<R: Runtime>(app: &AppHandle<R>, wait: Duration) -> Value {
    let until = Instant::now() + wait;
    let busy = async || {
        let flows = flows(app).await;
        let mut flows = flows.as_array().into_iter().flatten();
        let asked = flows.any(|flow| flow["background"] == false);
        let saves = app.try_state::<Arc<Saves>>();
        asked || saves.is_some_and(|saves| saves.unsaved().is_ok_and(|files| !files.is_empty()))
    };
    while busy().await && Instant::now() < until {
        sleep(LOOK).await;
    }
    state(app).await
}

/// Another scenario: its link is tried again now, also one that waited for an update or another account.
pub fn look_again<R: Runtime>(app: &AppHandle<R>) {
    let Some(news) = app.try_state::<Arc<News>>() else {
        return;
    };
    let news = news.inner().clone();
    tauri::async_runtime::spawn(async move { news.reconnect().await });
}
