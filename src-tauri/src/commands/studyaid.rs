//! studyAid's way to its server (RF-34): requests, streams and the link.

use std::sync::Arc;

use tauri::ipc::{Channel, InvokeResponseBody, Response};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError};
use crate::modules::studyaid::news::{Link, News};
use crate::modules::studyaid::streams::{StreamEvent, Streams};

/// The server's JSON as it came, `null` when it answered nothing. `held`: the server answers once a computer has done
/// something.
#[tauri::command]
pub async fn studyaid_request(
    backend: State<'_, Arc<Backend>>,
    request: ApiRequest,
    held: bool,
) -> Result<Response, StudyAidError> {
    let answer = match held {
        true => backend.wait(&request).await,
        false => backend.send(&request).await,
    };
    let answer = answer?.accepted()?.json_text()?;
    Ok(Response::new(InvokeResponseBody::Json(answer)))
}

#[tauri::command]
pub async fn studyaid_stream(
    app: AppHandle,
    id: Uuid,
    request: ApiRequest,
    on_event: Channel<StreamEvent>,
) -> Result<(), StudyAidError> {
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let streams = app.state::<Arc<Streams>>().inner().clone();
    streams.open(&backend, id, &request, on_event).await
}

#[tauri::command(async)]
pub fn studyaid_stop_stream(streams: State<Arc<Streams>>, id: Uuid) {
    streams.stop(id);
}

#[tauri::command(async)]
pub fn studyaid_link(news: State<Arc<News>>) -> Link {
    news.link()
}

/// Tries now, and answers how it went.
#[tauri::command]
pub async fn studyaid_reconnect(app: AppHandle) -> Link {
    let news = app.state::<Arc<News>>().inner().clone();
    news.reconnect().await
}
