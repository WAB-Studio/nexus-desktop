//! RNF-07: a test run drives studyAid against a server with fixtures on this PC, never a student's, and Claude runs none
//! of its agents. That server is a fake here.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use axum::body::Body;
use axum::extract::Request;
use axum::http::header;
use axum::response::IntoResponse;
use axum::routing::{any, get};
use axum::{Json, Router};
use futures_util::{StreamExt, stream};
use nexus_lib::adapters::claude::runner::{Callback, Runner};
use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::studyaid::events::Event;
use nexus_lib::adapters::studyaid::{ApiRequest, Backend, StudyAidError, Verb};
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::testing::FakeClaude;
use nexus_lib::testing::fakes::studyaid::{Fixtures, Refuses};
use nexus_lib::testing::fakes::{self, Fakes};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::sync::{mpsc, watch};

use crate::common::FakeSecrets;
use crate::studyaid_backend::events;

/// The module's way to its server in a test run.
async fn in_test_run(fixtures: Option<Fixtures>) -> (Backend, Arc<Fakes>) {
    let config = SupabaseConfig {
        url: "http://127.0.0.1:9".into(),
        publishable_key: "public".into(),
    };
    let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
    let real = "https://studyaid.example.com";
    let apps = BTreeMap::from([("studyaid".to_string(), real.to_string())]);
    let mcp = Arc::new(McpServers::new(apps, auth.clone()));
    let fakes = Arc::new(Fakes::default().with_studyaid(fixtures));
    let (base, _) = fakes::serve(fakes.clone()).await.unwrap();
    mcp.use_fakes(Some(base));
    (Backend::new(mcp, auth), fakes)
}

#[test]
fn everything_goes_to_the_server_with_fixtures_and_a_scenario_cuts_it() {
    block_on(async {
        let echo = any(async |request: Request| {
            assert_eq!(request.headers()[header::AUTHORIZATION], "Bearer fixtures");
            assert_eq!(request.headers()["x-studyaid-client"], "1");
            Json(json!({ "asked": request.uri().to_string() }))
        });
        let news = async || {
            let first = stream::iter(["event: hello\ndata: {}\n\n"]);
            events(Body::from_stream(
                first.chain(stream::pending()).map(Ok::<_, std::io::Error>),
            ))
            .into_response()
        };
        let routes = Router::new()
            .route("/api/echo/{id}", echo)
            .route("/api/notifications", get(news));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, routes).await });
        let (backend, fakes) = in_test_run(Fixtures::new(&url, "fixtures")).await;

        let ask = async || backend.read::<Value>("/api/echo/a%2Fb?x=1").await;
        let asked = json!({ "asked": "/api/echo/a%2Fb?x=1" });
        assert_eq!(ask().await.unwrap(), asked);
        let write = ApiRequest {
            method: Verb::Post,
            path: "/api/echo/1".into(),
            body: Some(json!({ "text": "Why?" })),
        };
        assert_eq!(backend.send(&write).await.unwrap().status, 200);
        // What it wrote, not what it read.
        let received = &fakes.received()["studyaid"];
        assert_eq!(received.len(), 1);
        assert_eq!(received[0]["path"], "/api/echo/1");
        assert_eq!(received[0]["body"], json!({ "text": "Why?" }));

        let mut news = backend
            .events(&ApiRequest::get("/api/notifications"))
            .await
            .unwrap();
        assert!(matches!(news.next().await, Ok(Some(Event { .. }))));
        fakes.refuse_studyaid(Some(Refuses::Outdated));
        assert_eq!(news.next().await, Err(StudyAidError::Unreachable));
        assert_eq!(ask().await, Err(StudyAidError::UpdateRequired));
        fakes.refuse_studyaid(Some(Refuses::NotInvited));
        assert_eq!(ask().await, Err(StudyAidError::NotAllowed));
        fakes.refuse_studyaid(None);
        fakes.set(&["studyaid"], false);
        assert_eq!(ask().await, Err(StudyAidError::Unreachable));
        let news = backend.events(&ApiRequest::get("/api/notifications")).await;
        assert_eq!(news.err(), Some(StudyAidError::Unreachable));
        fakes.set(&[], false);
        assert_eq!(ask().await.unwrap(), asked);
    });
}

#[test]
fn without_a_server_with_fixtures_on_this_pc_studyaid_is_not_in_the_test_run() {
    for url in [
        "https://studyaid.example.com",
        "http://studyaid.example.com",
        "http://192.168.1.4:4317",
        "http://127.0.0.1.example.com",
        "https://127.0.0.1:4317",
        "",
    ] {
        assert!(Fixtures::new(url, "token").is_none(), "{url}");
    }
    block_on(async {
        let (backend, _) = in_test_run(None).await;
        let answer = backend.read::<Value>("/api/status").await;
        assert_eq!(answer, Err(StudyAidError::TestRun));
    });
}

#[test]
fn an_agent_answers_what_the_test_run_has_for_it_never_claude() {
    block_on(async {
        let nowhere = std::env::temp_dir().join("nexus-no-sidecar");
        let reachable = Arc::new(AtomicBool::new(true));
        let runner = Arc::new(Runner::new(
            nowhere.join("node.exe"),
            nowhere.join("studyaid.mjs"),
            nowhere,
            reachable,
        ));
        let (said, mut heard) = mpsc::unbounded_channel();
        let run = async |agent: &str, message: &str| {
            let task = json!({
                "id": "t", "agent": agent, "task": "x", "message": { "text": message }, "show": "text",
                "session": { "kind": "resume", "id": "s-1", "fork": false, "stored": true },
            });
            let back = Callback {
                base: "http://127.0.0.1:9",
                key: "k",
            };
            let (_going, stop) = watch::channel(false);
            runner.run(task, back, stop, &said).await
        };
        runner.pretend(Some(FakeClaude::Answers));
        let turn = run("tutor", "Why?").await;
        assert_eq!(turn["sessionId"], "s-1");
        assert_eq!(turn["outcome"]["kind"], "done");
        let mut written = String::new();
        while let Ok((event, data)) = heard.try_recv() {
            if event == "delta" {
                written += data["text"].as_str().unwrap();
            }
        }
        let blocks = turn["outcome"]["blocks"].as_array().unwrap();
        let blocks: String = blocks.iter().filter_map(Value::as_str).collect();
        assert_eq!(written, blocks);
        // The sections asked for, which are all its server takes.
        let task =
            "<manual>`other`</manual>\n<task>\nWrite the sections `a` (A), `b` (B).\n</task>";
        let manual = run("manual", task).await;
        let sections = manual["outcome"]["output"]["sections"].as_array().unwrap();
        let topics: Vec<_> = sections.iter().map(|s| s["topic"].as_str()).collect();
        assert_eq!(topics, [Some("a"), Some("b")]);

        runner.pretend(Some(FakeClaude::Limited));
        let limited = run("tutor", "Why?").await;
        assert_eq!(limited["outcome"]["kind"], "usage_limit");
        // Out of the test run it is the sidecar's again, which is not there.
        runner.pretend(None);
        let real = run("tutor", "Why?").await;
        assert_eq!(real["outcome"]["code"], "sdk_error");
    });
}
