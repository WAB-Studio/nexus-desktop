//! `studyaid-media://localhost/api/…` (`modules::studyaid::media`). Only Nexus's own page asks: an embedded website's
//! webview gets nothing (RNF-08).

use std::sync::Arc;

use tauri::http::{Method, Request, StatusCode, header};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use crate::adapters::studyaid::Backend;
use crate::modules::studyaid::media::{answer, status};

pub fn serve<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    if ctx.webview_label() != crate::main_window::LABEL {
        return responder.respond(status(StatusCode::FORBIDDEN));
    }
    let backend = ctx.app_handle().try_state::<Arc<Backend>>();
    let (Some(backend), &Method::GET) = (backend, request.method()) else {
        return responder.respond(status(StatusCode::NOT_FOUND));
    };
    let backend = backend.inner().clone();
    tauri::async_runtime::spawn(async move {
        let path = request.uri().path_and_query().map_or("", |p| p.as_str());
        let range = request.headers().get(header::RANGE);
        let range = range.and_then(|range| range.to_str().ok());
        responder.respond(answer(&backend, path, range).await);
    });
}
