//! RF-34: this PC's work with studyAid's real server, on its fixtures, and the test run's agents in place of Claude. Not
//! with the others: it needs that server (`node scripts/studyaid-round.mjs <its repo in WSL> --server`, which says the two
//! variables) and some minutes, since what it checks is how long each side waits for the other.
//!
//! `cargo test --test flows the_whole_round -- --ignored --nocapture`

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use nexus_lib::adapters::claude::runner::Runner;
use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::studyaid::{ApiRequest, Backend, Verb};
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::adapters::whisper::WhisperStt;
use nexus_lib::core::background::BackgroundJobs;
use nexus_lib::modules::studyaid::voice::Voice;
use nexus_lib::modules::studyaid::worker::Worker;
use nexus_lib::ports::SecretStore;
use nexus_lib::testing::FakeClaude;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;
use tokio::task::JoinHandle;
use tokio::time::{Instant, sleep, timeout};
use uuid::Uuid;

use crate::common::FakeSecrets;
use crate::studyaid_proxy::draw;
use crate::studyaid_voice::{speaking, voice};

/// The way between a PC and the server, which can lose it without a word.
#[derive(Default)]
struct Wire {
    /// The connections of a network before this one are dead: nobody says so.
    network: AtomicU64,
    /// Nothing passes: the PC sleeps.
    asleep: AtomicBool,
}

impl Wire {
    async fn to(self: Arc<Self>, server: String) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((pc, _)) = listener.accept().await {
                let server = TcpStream::connect(&server).await.unwrap();
                let (pc, server) = (pc.into_split(), server.into_split());
                tokio::spawn(self.clone().pass(pc.0, server.1));
                tokio::spawn(self.clone().pass(server.0, pc.1));
            }
        });
        url
    }

    async fn pass(
        self: Arc<Self>,
        mut from: impl AsyncReadExt + Unpin,
        mut to: impl AsyncWriteExt + Unpin,
    ) {
        let network = self.network.load(Ordering::SeqCst);
        let mut bytes = vec![0; 64 * 1024];
        while let Ok(n @ 1..) = from.read(&mut bytes).await {
            while self.asleep.load(Ordering::SeqCst) {
                sleep(Duration::from_millis(50)).await;
            }
            if network != self.network.load(Ordering::SeqCst) {
                return std::future::pending().await;
            }
            if to.write_all(&bytes[..n]).await.is_err() {
                return;
            }
        }
    }
}

fn backend(url: String, token: &str) -> Arc<Backend> {
    let secrets = FakeSecrets::default();
    let session = json!({ "access_token": token, "refresh_token": "r", "expires_at": u32::MAX, "email": null });
    secrets
        .set("supabase.session", &session.to_string())
        .unwrap();
    let config = SupabaseConfig {
        url: "http://127.0.0.1:9".into(),
        publishable_key: "public".into(),
    };
    let auth = Arc::new(SupabaseAuth::new(config, Arc::new(secrets)));
    let apps = BTreeMap::from([("studyaid".to_string(), url)]);
    Arc::new(Backend::new(
        Arc::new(McpServers::new(apps, auth.clone())),
        auth,
    ))
}

struct Pc {
    wire: Arc<Wire>,
    worker: Arc<Worker>,
    following: JoinHandle<()>,
    _there: watch::Sender<Option<String>>,
}

async fn pc(server: &str, token: &str, secrets: &Arc<FakeSecrets>) -> Pc {
    let mute = voice(&std::env::temp_dir().join("nexus-no-voice"));
    with_voice(server, token, secrets, mute).await
}

async fn with_voice(
    server: &str,
    token: &str,
    secrets: &Arc<FakeSecrets>,
    voice: Arc<Voice>,
) -> Pc {
    let wire = Arc::new(Wire::default());
    let url = wire.clone().to(server.into()).await;
    let nowhere = std::env::temp_dir().join("nexus-no-sidecar");
    let reachable = Arc::new(AtomicBool::new(true));
    let runner = Runner::new(nowhere.clone(), nowhere.clone(), nowhere, reachable);
    runner.pretend(Some(FakeClaude::AlsoUnasked));
    let worker = Worker::new(
        backend(url, token),
        Arc::new(runner),
        voice,
        || {},
        draw(),
        secrets.clone(),
    );
    let worker = Arc::new(worker);
    let (there, server) = watch::channel(Some("here".to_string()));
    let works = worker.clone();
    let following =
        tokio::spawn(async move { works.follow(&BackgroundJobs::default(), server).await });
    Pc {
        wire,
        worker,
        following,
        _there: there,
    }
}

/// A screen of the student's.
struct Screen(Arc<Backend>);

impl Screen {
    async fn ask(&self, method: Verb, path: &str, body: Value) -> Value {
        let body = Some(body).filter(|body| !body.is_null());
        let request = ApiRequest {
            method,
            path: path.into(),
            body,
        };
        let answer = self.0.send(&request).await.unwrap().accepted();
        serde_json::from_str(&answer.unwrap().json_text().unwrap()).unwrap()
    }

    async fn flows(&self) -> Vec<Value> {
        let flows = self.ask(Verb::Get, "/api/flows", Value::Null).await;
        flows.as_array().unwrap().clone()
    }

    async fn start(&self, flow: &str, args: Value) -> String {
        let body = json!({ "flow": flow, "args": args, "key": Uuid::new_v4() });
        let info = self.ask(Verb::Post, "/api/flows", body).await;
        info["id"].as_str().unwrap().into()
    }

    /// The names of what it said, and its end.
    async fn follow(&self, id: &str) -> (Vec<String>, Value) {
        let request = ApiRequest {
            method: Verb::Post,
            path: format!("/api/flows/{id}/events"),
            body: Some(json!({ "after": 0 })),
        };
        let mut events = self.0.events(&request).await.unwrap();
        let mut said = Vec::new();
        loop {
            let event = events.next().await.unwrap().expect("it says its end");
            if event.event != "said" {
                return (said, json!({ event.event: event.data }));
            }
            said.push(event.data["event"].as_str().unwrap().to_string());
        }
    }
}

const ENDED: &str = "ended";

fn given(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| panic!("{name} is not set"))
}

/// The address of the server and a student's token.
fn fixtures() -> (String, String) {
    (
        given("NEXUS_STUDYAID_FIXTURES_URL"),
        given("NEXUS_STUDYAID_FIXTURES_TOKEN"),
    )
}

/// A PC with its real voice, for a round with a browser: it works for that student, and says a code that lends it, until
/// there is a `stop` in the folder of `NEXUS_VOICE`, which has `onnxruntime.dll`, Piper's `voices/`, the Whisper
/// model that `NEXUS_EAR` says, and Qwen in `qwen/` if it is to speak:
/// `cargo test --test flows a_pc_with_its_voice -- --ignored --nocapture`
#[test]
#[ignore = "needs studyAid's server on its fixtures, voices and a Whisper model"]
fn a_pc_with_its_voice() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let (url, token) = fixtures();
    let dir = PathBuf::from(given("NEXUS_VOICE"));
    let ears = Arc::new(WhisperStt::new(dir.join(given("NEXUS_EAR"))));
    block_on(async {
        let server = url.strip_prefix("http://").unwrap();
        let voice = speaking(&dir, ears);
        let pc = with_voice(server, &token, &Arc::default(), voice).await;
        sleep(Duration::from_secs(2)).await;
        println!(
            "it lends itself: {}",
            pc.worker.lending_code().await.unwrap()
        );
        while !dir.join("stop").exists() {
            sleep(Duration::from_millis(200)).await;
        }
        pc.worker.leave().await;
        pc.following.abort();
    });
}

#[test]
#[ignore = "needs studyAid's server on its fixtures, and some minutes"]
fn the_whole_round() {
    let (url, token) = fixtures();
    let server = url.strip_prefix("http://").unwrap().to_string();
    block_on(async {
        let screen = Screen(backend(url.clone(), &token));
        let exercises = screen
            .ask(Verb::Get, "/api/exercises?page=0", Value::Null)
            .await;
        let open = exercises["open"].as_array().unwrap();
        let exercise = open.iter().find(|e| e["diagnostic"] != true).unwrap();
        let exercise = exercise["id"].as_str().unwrap().to_string();
        let start = format!("/api/exercises/{exercise}/start");
        screen.ask(Verb::Post, &start, json!({})).await;
        let turn = |text: &str| json!({ "exerciseId": exercise, "text": text });

        // With no computer, whoever waits is told why.
        let alone = screen.start("tutor-turn", turn("Why?")).await;
        let (_, end) = timeout(Duration::from_secs(15), screen.follow(&alone))
            .await
            .unwrap();
        println!("with no computer: {end}");
        assert_eq!(end["failed"]["status"], 503);

        let first = pc(&server, &token, &Arc::default()).await;
        sleep(Duration::from_secs(1)).await;
        let again = screen
            .start("tutor-retry", json!({ "exerciseId": exercise }))
            .await;
        let (said, end) = screen.follow(&again).await;
        println!("a tutor's turn: {said:?} {end}");
        assert!(end.get(ENDED).is_some() && said.contains(&"activity".to_string()));
        let designer = screen
            .start("designer-turn", json!({ "text": "And after this course?" }))
            .await;
        let (said, end) = screen.follow(&designer).await;
        println!("the designer, with its tools: {said:?} {end}");
        assert!(end.get(ENDED).is_some() && said.contains(&"proposal".to_string()));

        // The PC changes network: its question is dead and nobody knows.
        sleep(Duration::from_secs(2)).await;
        first.wire.network.fetch_add(1, Ordering::SeqCst);
        let began = Instant::now();
        let id = screen.start("tutor-turn", turn("And then?")).await;
        sleep(Duration::from_secs(12)).await;
        let waits = screen.flows().await;
        assert!(
            waits
                .iter()
                .any(|f| f["id"] == *id && f["unanswered"] == true)
        );
        let (_, end) = screen.follow(&id).await;
        println!("another network: {end} after {:?}", began.elapsed());
        assert!(end.get(ENDED).is_some() && began.elapsed() < Duration::from_secs(60));

        // It sleeps in the middle of a turn: cut, and the next one goes as before.
        let id = screen.start("tutor-turn", turn("[slow] Why?")).await;
        sleep(Duration::from_secs(3)).await;
        first.wire.asleep.store(true, Ordering::SeqCst);
        let began = Instant::now();
        let (_, end) = screen.follow(&id).await;
        println!("asleep: {end} after {:?}", began.elapsed());
        assert_eq!(end["failed"]["status"], 410);
        first.wire.asleep.store(false, Ordering::SeqCst);
        sleep(Duration::from_secs(1)).await;
        let id = screen.start("tutor-turn", turn("Awake?")).await;
        let (_, end) = screen.follow(&id).await;
        println!("awake: {end}");
        assert!(end.get(ENDED).is_some());

        // Two: each turn stays with the one that took it, and it is cut when that one says goodbye.
        let second = pc(&server, &token, &Arc::default()).await;
        sleep(Duration::from_secs(1)).await;
        let id = screen.start("tutor-turn", turn("[slow] Which?")).await;
        sleep(Duration::from_secs(3)).await;
        let asked = |pc: &Pc| pc.worker.flows().iter().any(|f| f.flow == "tutor-turn");
        let (has, other) = match asked(&first) {
            true => (&first, &second),
            false => (&second, &first),
        };
        assert!(asked(has) && !asked(other));
        let began = Instant::now();
        let leaves = async {
            sleep(Duration::from_millis(200)).await;
            has.worker.leave().await;
        };
        let ((_, end), ()) = tokio::join!(screen.follow(&id), leaves);
        println!("goodbye: {end} after {:?}", began.elapsed());
        assert!(end["failed"]["status"] == 410 && began.elapsed() < Duration::from_secs(3));
        let id = screen.start("tutor-turn", turn("And the other?")).await;
        let (_, end) = screen.follow(&id).await;
        println!("the other one: {end}");
        assert!(end.get(ENDED).is_some());
        for pc in [&first, &second] {
            pc.worker.leave().await;
            pc.following.abort();
        }

        // Two with one id, as in a copied Windows: each ends with its own, and they work.
        let secrets = Arc::new(FakeSecrets::default());
        let copies = [
            pc(&server, &token, &secrets).await,
            pc(&server, &token, &secrets).await,
        ];
        let id = || secrets.get("studyaid.computer").unwrap();
        let copied = id();
        sleep(Duration::from_secs(3)).await;
        let new = id();
        assert_ne!(copied, new);
        let turn = screen.start("tutor-turn", turn("Which of them?")).await;
        let (_, end) = screen.follow(&turn).await;
        println!("two with one id: {end}");
        assert!(end.get(ENDED).is_some());
        assert_eq!(id(), new, "once");
        for pc in &copies {
            pc.following.abort();
        }
    });
}
