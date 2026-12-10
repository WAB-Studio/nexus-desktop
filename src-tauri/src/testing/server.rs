//! The test MCP's socket: 127.0.0.1 on a random port, streamable HTTP at `/mcp`, every request with the key.

use axum::Router;
use axum::extract::{Request, State};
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
use crate::adapters::bearer;

/// Serves on `port` (any free one if 0 or taken); returns the port and the task serving it.
pub async fn serve<R: Runtime>(
    app: AppHandle<R>,
    port: u16,
) -> std::io::Result<(u16, JoinHandle<()>)> {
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
    let listener = match TcpListener::bind(("127.0.0.1", port)).await {
        Ok(listener) => listener,
        Err(_) if port != 0 => TcpListener::bind("127.0.0.1:0").await?,
        Err(e) => return Err(e),
    };
    let port = listener.local_addr()?.port();
    let task = tauri::async_runtime::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            log::warn!("test MCP stopped: {e}");
        }
    });
    Ok((port, task))
}

/// RNF-08: only `Authorization: Bearer <key>` of the current activation, never from a web page.
async fn guard<R: Runtime>(
    State(app): State<AppHandle<R>>,
    request: Request,
    next: Next,
) -> Response {
    match bearer::check(request.headers(), |key| app.state::<TestMcp>().accepts(key)) {
        Ok(()) => next.run(request).await,
        Err(status) => status.into_response(),
    }
}
