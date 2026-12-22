//! RF-34: the way of studyAid's agents to its server, on this PC. Only the process that got the key passes, only to the
//! tools and the sessions, with the student's token put on the way; an answer passes byte by byte, however long it
//! takes, and whoever leaves cuts it on both sides.

use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::Path;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{any, get};
use futures_util::{StreamExt, stream};
use nexus_lib::adapters::studyaid::StudyAidError;
use nexus_lib::adapters::studyaid::proxy::{Draw, Proxy};
use nexus_lib::modules::studyaid::draw::Kind;
use reqwest::{Client, RequestBuilder};
use tauri::async_runtime::block_on;
use tokio::sync::mpsc;
use tokio::time::{Instant, sleep, timeout};

use crate::studyaid_backend::{Connection, events, studyaid};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\x00\xff\xfe";

/// A picture of the logos; none of a section.
pub fn draw() -> Draw {
    Box::new(|drawing| {
        Box::pin(async move {
            match drawing.kind {
                Kind::Logos => Ok(PNG.to_vec()),
                Kind::Blocks => Err(StudyAidError::Failed),
            }
        })
    })
}

#[test]
fn only_the_sidecar_passes_and_only_to_the_tools_and_the_sessions() {
    block_on(async {
        let tools = any(async |method: Method, headers: HeaderMap, body: Bytes| {
            assert_eq!(headers["x-studyaid-task"], "t-1");
            assert_eq!(headers["mcp-session-id"], "s");
            assert!(!headers.contains_key("cookie"));
            if method == Method::GET {
                return StatusCode::METHOD_NOT_ALLOWED.into_response();
            }
            match &body[..] {
                b"old" => (StatusCode::UPGRADE_REQUIRED, "{}").into_response(),
                _ => (
                    [("content-type", "image/png"), ("mcp-session-id", "s")],
                    PNG,
                )
                    .into_response(),
            }
        });
        let session = async |Path(id): Path<String>| format!("[\"{id}\"]");
        let routes = Router::new()
            .route("/mcp", tools)
            .route("/api/sdk-sessions/{id}", get(session))
            .fallback(async || panic!("nothing else of the server's is asked"));
        let (backend, account) = studyaid(routes).await;
        let proxy = Proxy::serve(backend, draw()).await.unwrap();
        let http = Client::new();
        let as_claude = |request: RequestBuilder| {
            (request.bearer_auth(&proxy.key))
                .header("x-studyaid-task", "t-1")
                .header("mcp-session-id", "s")
                .header("cookie", "a=b")
        };
        let url = |path: &str| format!("{}{path}", proxy.base);
        let status =
            async |request: RequestBuilder| request.send().await.unwrap().status().as_u16();

        // The token dies on the way: Claude never knows.
        *account.accepted.lock().unwrap() = "jwt-2".into();
        let answer = as_claude(http.post(url("/mcp")).body("call"));
        let answer = answer.send().await.unwrap();
        assert_eq!(answer.headers()["content-type"], "image/png");
        assert_eq!(answer.headers()["mcp-session-id"], "s");
        assert_eq!(answer.bytes().await.unwrap(), PNG);
        assert_eq!(account.refreshes.load(Ordering::SeqCst), 1);
        assert_eq!(proxy.failure("t-1"), None);

        // Why the tools failed is kept for the task that wanted them, until they answer.
        assert_eq!(
            status(as_claude(http.post(url("/mcp")).body("old"))).await,
            426
        );
        assert_eq!(proxy.failure("t-1").as_deref(), Some("HTTP 426"));
        assert_eq!(status(as_claude(http.get(url("/mcp")))).await, 405);
        assert_eq!(
            proxy.failure("t-1"),
            None,
            "no stream of its own is no failure"
        );

        let session = as_claude(http.get(url("/api/sdk-sessions/s-1"))).send();
        assert_eq!(session.await.unwrap().text().await.unwrap(), "[\"s-1\"]");
        let logos = as_claude(http.post(url("/draw/logos")).body("{}")).send();
        assert_eq!(logos.await.unwrap().bytes().await.unwrap(), PNG);
        assert_eq!(
            status(as_claude(http.post(url("/draw/blocks")).body("{}"))).await,
            503
        );

        for path in [
            "/api/status",
            "/api/flows",
            "/api/sdk-sessions/..%2fstatus",
            "/api/sdk-sessions/a%3fb",
            "/",
        ] {
            assert_eq!(status(as_claude(http.get(url(path)))).await, 404, "{path}");
        }
        assert_eq!(status(http.post(url("/mcp"))).await, 401);
        assert_eq!(
            status(http.post(url("/mcp")).bearer_auth("guess")).await,
            401
        );
        let page = as_claude(http.post(url("/mcp"))).header("origin", "https://a.com");
        assert_eq!(status(page).await, 403);
        let renamed = as_claude(http.post(url("/mcp"))).header("host", "a.com");
        assert_eq!(status(renamed).await, 403);
    });
}

#[test]
fn a_long_call_passes_as_it_comes_and_leaving_cuts_it_at_the_server() {
    block_on(async {
        let (left, mut gone) = mpsc::unbounded_channel();
        let tools = any(async move |body: Bytes| {
            let connection = Connection(left);
            if &body[..] == b"silent" {
                sleep(Duration::from_secs(60)).await;
            }
            let said = |text: &'static str| Ok::<_, std::io::Error>(text);
            let first = stream::iter([said("event: a\n\n")]);
            let last = stream::once(async move {
                sleep(Duration::from_secs(3)).await;
                let _held = &connection;
                said("event: b\n\n")
            });
            events(Body::from_stream(first.chain(last)))
        });
        let (backend, _) = studyaid(Router::new().route("/mcp", tools)).await;
        let proxy = Proxy::serve(backend, draw()).await.unwrap();
        let call = async |body: &'static str| {
            let request = Client::new().post(format!("{}/mcp", proxy.base));
            request
                .bearer_auth(&proxy.key)
                .body(body)
                .send()
                .await
                .unwrap()
        };

        let started = Instant::now();
        let mut answer = call("tool").await;
        assert_eq!(answer.chunk().await.unwrap().unwrap(), "event: a\n\n");
        assert!(started.elapsed() < Duration::from_secs(2), "not gathered");
        assert_eq!(answer.chunk().await.unwrap().unwrap(), "event: b\n\n");
        assert_eq!(answer.chunk().await.unwrap(), None);
        assert_eq!(gone.recv().await, Some(()));

        // Claude stops halfway through an answer, and before there is one.
        let mut answer = call("tool").await;
        answer.chunk().await.unwrap();
        drop(answer);
        let cut = timeout(Duration::from_secs(2), gone.recv()).await;
        assert_eq!(cut, Ok(Some(())), "halfway");
        assert!(
            timeout(Duration::from_millis(500), call("silent"))
                .await
                .is_err()
        );
        let cut = timeout(Duration::from_secs(2), gone.recv()).await;
        assert_eq!(cut, Ok(Some(())), "with nothing said yet");
    });
}

#[test]
fn a_server_that_is_not_there_is_told_apart() {
    block_on(async {
        let (backend, account) = studyaid(Router::new()).await;
        *account.accepted.lock().unwrap() = "none".into();
        let proxy: Arc<Proxy> = Proxy::serve(backend, draw()).await.unwrap();
        let call = Client::new().post(format!("{}/mcp", proxy.base));
        let call = call
            .bearer_auth(&proxy.key)
            .header("x-studyaid-task", "t-1");
        assert_eq!(call.send().await.unwrap().status(), 401);
        let why = proxy.failure("t-1");
        assert_eq!(why.as_deref(), Some("sign_in_required"));
    });
}
