//! `studyaid-media://localhost/…` (`modules::studyaid::media`). Only Nexus's own page asks: an embedded website's
//! webview gets nothing (RNF-08).

use std::sync::Arc;

use tauri::http::{Method, Request, StatusCode, header};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use crate::adapters::studyaid::Backend;
use crate::modules::studyaid::media::{answer, sound, status};
use crate::modules::studyaid::voice::Voice;

pub fn serve<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    if ctx.webview_label() != crate::main_window::LABEL {
        return responder.respond(status(StatusCode::FORBIDDEN));
    }
    let app = ctx.app_handle().clone();
    let backend = app.try_state::<Arc<Backend>>();
    let (Some(backend), &Method::GET) = (backend, request.method()) else {
        return responder.respond(status(StatusCode::NOT_FOUND));
    };
    let backend = backend.inner().clone();
    tauri::async_runtime::spawn(async move {
        let path = request.uri().path_and_query().map_or("", |p| p.as_str());
        let range = request.headers().get(header::RANGE);
        let range = range.and_then(|range| range.to_str().ok());
        if path.starts_with("/voice/") {
            return responder.respond(sound(app.state::<Voice>().kept(path), range));
        }
        let speak = async |recipe| {
            let said = app.state::<Voice>().sound(&backend, recipe).await;
            said.map(|(sound, _)| sound)
        };
        responder.respond(answer(&backend, speak, path, range).await);
    });
}
