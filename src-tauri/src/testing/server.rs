//! The test MCP's socket: 127.0.0.1 on a random port, streamable HTTP at `/mcp`, every request with the key.

use axum::Router;
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use rmcp::transport::streamable_http_server::{
    StreamableHttpService, session::local::LocalSessionManager,
};
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Manager, Runtime};
use tokio::net::TcpListener;

use super::TestMcp;
use super::tools::Tester;

/// Returns the MCP's URL and the task serving it.
pub async fn serve<R: Runtime>(app: AppHandle<R>) -> std::io::Result<(String, JoinHandle<()>)> {
    let tester = app.clone();
    let service = StreamableHttpService::new(
        move || Ok(Tester::new(tester.clone())),
        LocalSessionManager::default().into(),
        // Its default `Host` check (loopback names only) also stops DNS rebinding.
        Default::default(),
    );
    let router = Router::new()
        .route_service("/mcp", service)
        .layer(middleware::from_fn_with_state(app, guard::<R>));
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}/mcp", listener.local_addr()?);
    let task = tauri::async_runtime::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            log::warn!("test MCP stopped: {e}");
        }
    });
    Ok((url, task))
}

/// RNF-08: a web page (an embedded site included) always sends `Origin`, so any request with one is refused; the
/// rest need `Authorization: Bearer <key>` of the current activation.
async fn guard<R: Runtime>(
    State(app): State<AppHandle<R>>,
    request: Request,
    next: Next,
) -> Response {
    if request.headers().contains_key(header::ORIGIN) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let bearer = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "));
    if !bearer.is_some_and(|key| app.state::<TestMcp>().accepts(key)) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    next.run(request).await
}
