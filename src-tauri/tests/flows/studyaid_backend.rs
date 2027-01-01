//! RF-34: Nexus's way to studyAid's server. The student's token goes with every request and nowhere else, a 401 refreshes
//! the session once, and the page follows a stream until it ends, is cut or is stopped. The server and Supabase Auth
//! are fakes.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{StreamExt, stream};
use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::speaking::{Recipe, Sound, SpeakError};
use nexus_lib::adapters::studyaid::{ApiRequest, Backend, StudyAidError, Verb, refusal};
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::modules::studyaid::media;
use nexus_lib::modules::studyaid::streams::Streams;
use nexus_lib::modules::studyaid::voice::RECIPE;
use nexus_lib::ports::SecretStore;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tauri::ipc::{Channel, InvokeResponseBody};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::common::FakeSecrets;

/// Supabase Auth, whose refreshes hand out `jwt-2`, `jwt-3`…, and the token studyAid takes now.
pub struct Account {
    pub refreshes: AtomicUsize,
    pub accepted: Mutex<String>,
}

/// `routes` served as studyAid for a student signed in with `jwt-1`; any other token, or another contract, is refused
/// as the real one does.
pub async fn studyaid(routes: Router) -> (Arc<Backend>, Arc<Account>) {
    let account = Arc::new(Account {
        refreshes: AtomicUsize::new(0),
        accepted: Mutex::new("jwt-1".into()),
    });
    let refresh = async |State(account): State<Arc<Account>>| {
        let n = account.refreshes.fetch_add(1, Ordering::SeqCst) + 2;
        Json(
            json!({ "access_token": format!("jwt-{n}"), "refresh_token": "r", "expires_at": u32::MAX }),
        )
    };
    let auth_url = serve(
        Router::new()
            .route("/auth/v1/token", post(refresh))
            .with_state(account.clone()),
    )
    .await;
    let url = serve(routes.layer(middleware::from_fn_with_state(account.clone(), signed_in))).await;
    let secrets = FakeSecrets::default();
    let session = json!({ "access_token": "jwt-1", "refresh_token": "r", "expires_at": u32::MAX, "email": null });
    secrets
        .set("supabase.session", &session.to_string())
        .unwrap();
    let config = SupabaseConfig {
        url: auth_url,
        publishable_key: "public".into(),
    };
    let auth = Arc::new(SupabaseAuth::new(config, Arc::new(secrets)));
    let apps = BTreeMap::from([("studyaid".to_string(), url)]);
    let mcp = Arc::new(McpServers::new(apps, auth.clone()));
    (Arc::new(Backend::new(mcp, auth)), account)
}

async fn signed_in(State(account): State<Arc<Account>>, request: Request, next: Next) -> Response {
    let headers = request.headers();
    assert_eq!(headers["x-studyaid-client"], "1");
    let accepted = format!("Bearer {}", account.accepted.lock().unwrap());
    if headers[header::AUTHORIZATION] != accepted {
        let error = json!({ "error": "Sign in", "code": "signed_out" });
        return (StatusCode::UNAUTHORIZED, Json(error)).into_response();
    }
    next.run(request).await
}

async fn serve(router: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await });
    url
}

/// Server-Sent Events.
pub fn events(body: Body) -> Response {
    ([(header::CONTENT_TYPE, "text/event-stream")], body).into_response()
}

#[test]
fn a_request_carries_the_token_and_a_401_refreshes_it_once() {
    block_on(async {
        let echo = post(async |Json(body): Json<Value>| Json(json!({ "got": body })));
        let (backend, account) = studyaid(Router::new().route("/api/echo", echo)).await;
        let request = ApiRequest {
            method: Verb::Post,
            path: "/api/echo".into(),
            body: Some(json!({ "answer": 42 })),
        };
        let ask = async || {
            let reply = backend.send(&request).await?.accepted()?;
            reply.json_text()
        };
        assert_eq!(ask().await.unwrap(), r#"{"got":{"answer":42}}"#);
        assert_eq!(account.refreshes.load(Ordering::SeqCst), 0);

        // The token died: the same request, body included, goes again with a new one.
        *account.accepted.lock().unwrap() = "jwt-2".into();
        assert_eq!(ask().await.unwrap(), r#"{"got":{"answer":42}}"#);
        assert_eq!(account.refreshes.load(Ordering::SeqCst), 1);

        // Refused again after a refresh: no loop.
        *account.accepted.lock().unwrap() = "none".into();
        assert_eq!(ask().await, Err(StudyAidError::SignInRequired));
        assert_eq!(account.refreshes.load(Ordering::SeqCst), 2);
    });
}

#[test]
fn the_token_never_leaves_for_another_address() {
    block_on(async {
        let hits = Arc::new(AtomicUsize::new(0));
        let count = |hits: &Arc<AtomicUsize>| {
            let hits = hits.clone();
            async move || {
                hits.fetch_add(1, Ordering::SeqCst);
            }
        };
        let evil = serve(Router::new().fallback(count(&hits))).await;
        let host = evil.strip_prefix("http://").unwrap().to_string();
        let away = evil.clone();
        let routes = Router::new()
            .route(
                "/api/away",
                get(async move || Redirect::temporary(&format!("{away}/api/x"))),
            )
            // Whatever is not the API: the tools, the health, another path.
            .fallback(count(&hits));
        let (backend, _) = studyaid(routes).await;
        for path in [
            format!("//{host}/api/x"),
            format!("/\\{host}/api/x"),
            format!("/\t/{host}/api/x"),
            format!("{evil}/api/x"),
            format!("@{host}/api/x"),
            format!("api/../../{host}/api/x"),
            "/mcp".into(),
            "/api/../mcp".into(),
            "/api/..\\mcp".into(),
            "/api/%2e%2e/mcp".into(),
            "/api/..%2fmcp".into(),
            "/api/x/%2E.%5C..%2Fmcp".into(),
            "/apixyz".into(),
            "/api".into(),
            "".into(),
            "ñ".into(),
        ] {
            let answer = backend.send(&ApiRequest::get(&path)).await;
            assert!(matches!(answer, Err(StudyAidError::Failed)), "{path}");
        }
        // The server itself can't send it elsewhere either.
        let away = backend.send(&ApiRequest::get("/api/away")).await.unwrap();
        assert_eq!(away.status, 307);
        assert_eq!(hits.load(Ordering::SeqCst), 0);
        // What looks alike and is right: a file's name, a query.
        for path in ["/api/files/a..b/c%20d.md", "/api/log?x=../y"] {
            assert!(backend.api(path).is_ok(), "{path}");
        }
    });
}

#[test]
fn an_answer_says_what_the_page_can_do() {
    block_on(async {
        let answers = async |Path(status): Path<u16>| {
            let body = match status {
                403 => r#"{"error":"Not yours"}"#,
                404 => r#"{"error":"No such exercise"}"#,
                410 => r#"{"error":"Cut","code":"flow_cut"}"#,
                426 => r#"{"error":"Old","code":"client_outdated"}"#,
                200 | 400 => "<html>Sign in to the hotel</html>",
                _ => "",
            };
            (StatusCode::from_u16(status).unwrap(), body).into_response()
        };
        let invited = async || {
            let error = json!({ "error": "Who?", "code": "not_invited" });
            (StatusCode::FORBIDDEN, Json(error))
        };
        let routes = Router::new()
            .route("/api/status/{status}", get(answers))
            .route("/api/invited", get(invited));
        let (backend, _) = studyaid(routes).await;
        let ask = async |path: &str| {
            let reply = backend.send(&ApiRequest::get(path)).await?;
            reply.accepted()?.json_text()
        };
        let refused = |status, message: &str| StudyAidError::Refused {
            status,
            message: message.into(),
        };
        for (status, expected) in [
            (204, Ok("null".to_string())),
            (200, Err(StudyAidError::Failed)),
            (400, Err(StudyAidError::Failed)),
            (403, Err(refused(403, "Not yours"))),
            (404, Err(refused(404, "No such exercise"))),
            (410, Err(refused(410, "Cut"))),
            (426, Err(StudyAidError::UpdateRequired)),
            (500, Err(StudyAidError::Failed)),
            (503, Err(StudyAidError::Restarting)),
        ] {
            let answer = ask(&format!("/api/status/{status}")).await;
            assert_eq!(answer, expected, "{status}");
        }
        assert_eq!(ask("/api/invited").await, Err(StudyAidError::NotAllowed));
        let open = refusal(403, br#"{"error":"Who?","code":"not_joined"}"#);
        assert_eq!(open, StudyAidError::NotJoined);
        assert_eq!(
            serde_json::to_value(refused(404, "No")).unwrap(),
            json!({ "code": "refused", "detail": { "status": 404, "message": "No" } })
        );
    });
}

/// Says when what holds it is dropped.
pub struct Connection(pub mpsc::UnboundedSender<()>);

impl Drop for Connection {
    fn drop(&mut self) {
        let _ = self.0.send(());
    }
}

/// A page's channel, and what reaches it.
pub fn page<T>() -> (Channel<T>, mpsc::UnboundedReceiver<Value>) {
    let (sent, received) = mpsc::unbounded_channel();
    let channel = Channel::new(move |body| {
        let InvokeResponseBody::Json(text) = body else {
            panic!("not JSON")
        };
        let _ = sent.send(serde_json::from_str(&text).unwrap());
        Ok(())
    });
    (channel, received)
}

#[test]
fn a_stream_reaches_the_page_until_it_ends_is_cut_or_is_stopped() {
    block_on(async {
        let said = |text: &'static str| Ok::<_, std::io::Error>(text);
        let tests = post(async move || {
            events(Body::from_stream(stream::iter([
                said("event: ping\ndata: {}\n\nevent: output\ndata: {\"text\":\"a\"}\n\n"),
                said("event: output\ndata: {\"te"),
                said("xt\":\"b\"}\n\nevent: result\ndata: {\"exitCode\":0}\n\n"),
            ])))
        });
        let cut = post(async move || {
            let broken = Err(std::io::Error::other("the server died"));
            let first = said("event: output\ndata: {\"text\":\"a\"}\n\n");
            let parts = stream::iter([first, broken]).then(async |part| {
                tokio::time::sleep(Duration::from_millis(100)).await;
                part
            });
            events(Body::from_stream(parts))
        });
        let (left, mut gone) = mpsc::unbounded_channel();
        let endless = post(async move || {
            let connection = Connection(left);
            let first = stream::iter([said("event: output\ndata: {\"text\":\"a\"}\n\n")]);
            let rest = stream::pending().inspect(move |_| {
                let _held = &connection;
            });
            events(Body::from_stream(first.chain(rest)))
        });
        let busy = async || (StatusCode::CONFLICT, Json(json!({ "error": "Already" })));
        let routes = Router::new()
            .route("/api/tests", tests)
            .route("/api/cut", cut)
            .route("/api/endless", endless)
            .route("/api/busy", post(busy));
        let (backend, _) = studyaid(routes).await;
        let streams = Arc::new(Streams::default());
        let open = async |path: &str| {
            let (channel, received) = page();
            let id = Uuid::new_v4();
            let request = ApiRequest {
                method: Verb::Post,
                path: path.into(),
                body: Some(json!({})),
            };
            let opened = streams.open(&backend, id, &request, channel).await;
            opened.map(|()| (id, received))
        };
        let output = |text| json!({ "kind": "event", "event": "output", "data": { "text": text } });

        let (_, mut page) = open("/api/tests").await.unwrap();
        // What came close together goes together, and no ping.
        assert_eq!(page.recv().await, Some(output("ab")));
        let result = json!({ "kind": "event", "event": "result", "data": { "exitCode": 0 } });
        assert_eq!(page.recv().await, Some(result));
        assert_eq!(page.recv().await, Some(json!({ "kind": "end" })));
        assert_eq!(page.recv().await, None, "nothing after its end");

        let (_, mut page) = open("/api/cut").await.unwrap();
        assert_eq!(page.recv().await, Some(output("a")));
        let failed = json!({ "kind": "failed", "code": "unreachable" });
        assert_eq!(page.recv().await, Some(failed));

        let (id, mut page) = open("/api/endless").await.unwrap();
        assert_eq!(page.recv().await, Some(output("a")));
        streams.stop(id);
        assert_eq!(page.recv().await, Some(json!({ "kind": "end" })));
        let gone = tokio::time::timeout(Duration::from_secs(5), gone.recv()).await;
        assert_eq!(gone, Ok(Some(())), "the server learns of it");

        let refused = open("/api/busy").await.err();
        let message = "Already".to_string();
        assert_eq!(
            refused,
            Some(StudyAidError::Refused {
                status: 409,
                message
            })
        );
    });
}

#[test]
fn sounds_and_images_reach_the_page_with_their_errors() {
    block_on(async {
        let file =
            |kind: &'static str| get(async move || ([(header::CONTENT_TYPE, kind)], "0123456789"));
        let recipe = |voice: &'static str| {
            let turns = json!([{ "voice": voice, "sentences": [[1, 5, 2]] }]);
            let recipe = json!({ "key": "k", "turns": turns }).to_string();
            get(async move |headers: HeaderMap| {
                assert_eq!(headers[header::ACCEPT], RECIPE);
                ([(header::CONTENT_TYPE, RECIPE)], recipe)
            })
        };
        // Joe is on this PC.
        let say = async |recipe: Recipe| match recipe.turns[0].voice.as_str() {
            "joe" => Ok(Sound {
                name: "k.piper.flac".into(),
                kind: "audio/flac",
                bytes: b"0123456789".into(),
            }),
            _ => Err(SpeakError::NotHere),
        };
        let missing = async |Path(status): Path<u16>, headers: HeaderMap| {
            assert!(!headers.contains_key(header::RANGE));
            let error = json!({ "error": "No voice for it" });
            (StatusCode::from_u16(status).unwrap(), Json(error))
        };
        let routes = Router::new()
            .route("/api/cards/1/audio", recipe("joe"))
            .route("/api/cards/2/audio", recipe("amy"))
            .route("/api/image", file("image/png"))
            .route("/api/bank/r1/audio", file("audio/mpeg"))
            .route("/api/profile", file("application/json"))
            .route("/api/missing/{status}", get(missing));
        let (backend, _) = studyaid(routes).await;
        let ask = async |path: &str, range: Option<&str>| {
            let answer = media::answer(&backend, say, path, range).await;
            let kind = answer.headers().get("content-type").cloned();
            let kind = kind.map(|kind| kind.to_str().unwrap().to_string());
            (answer.status().as_u16(), kind, answer.into_body())
        };
        let png = Some("image/png".to_string());
        assert_eq!(
            ask("/api/image?v=3", None).await,
            (200, png, b"0123456789".into())
        );
        let mpeg = Some("audio/mpeg".to_string());
        assert_eq!(
            ask("/api/bank/r1/audio", None).await,
            (200, mpeg, b"0123456789".into())
        );
        // The player goes to a point of the sound.
        let flac = Some("audio/flac".to_string());
        let part = ask("/api/cards/1/audio", Some("bytes=4-")).await;
        assert_eq!(part, (206, flac, b"456789".into()));
        let past = ask("/api/cards/1/audio", Some("bytes=50-40")).await;
        assert_eq!(past, (416, None, vec![]));
        // The page falls back to another voice on either.
        assert_eq!(ask("/api/missing/404", None).await, (404, None, vec![]));
        assert_eq!(ask("/api/missing/503", None).await, (503, None, vec![]));
        assert_eq!(ask("/api/cards/2/audio", None).await, (503, None, vec![]));
        assert_eq!(ask("/api/profile", None).await, (404, None, vec![]));
        assert_eq!(ask("/mcp", None).await, (404, None, vec![]));
    });
}
