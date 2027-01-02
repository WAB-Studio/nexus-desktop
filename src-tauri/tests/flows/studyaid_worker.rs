//! RF-34: this PC takes studyAid's work. Nothing is lost nor done twice though answers are lost, what nobody wants any
//! more stops, and the server always knows what there is in hand. Its server is a fake of `app/shared/work.ts`, and a
//! script stands in for the sidecar (tests/fixtures/studyaid-runner.mjs).

use std::collections::{BTreeMap, VecDeque};
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use nexus_lib::adapters::claude::runner::Runner;
use nexus_lib::core::background::{BackgroundJobs, Job, JobState};
use nexus_lib::modules::studyaid::worker::{Cut, FlowInfo, Worker, cut_by_quitting};
use nexus_lib::ports::SecretStore;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::sync::{Notify, watch};
use tokio::task::JoinHandle;
use tokio::time::{sleep, timeout};
use uuid::Uuid;

use crate::common::FakeSecrets;
use crate::studyaid_backend::studyaid;
use crate::studyaid_proxy::draw;
use crate::studyaid_voice::voice;

const PC: Uuid = Uuid::from_u128(7);
const ID: &str = "studyaid.computer";

#[derive(Default)]
struct Server {
    /// What the next questions are answered.
    told: Mutex<VecDeque<Value>>,
    /// What there is to do, by its id.
    items: Mutex<BTreeMap<String, Value>>,
    /// Every request, what it is and its body.
    asked: Mutex<Vec<(String, Value)>>,
    /// Answers to lose, by what they answer: it is done, and its answer never arrives.
    lost: Mutex<Vec<&'static str>>,
    /// What is over.
    over: Mutex<Vec<&'static str>>,
    down: AtomicBool,
    /// What was heard is more than it takes.
    strict: AtomicBool,
    /// Another computer asks with `PC` too.
    copied: AtomicBool,
    news: Notify,
}

impl Server {
    fn tell(&self, fetch: &[&str], stop: &[&str]) {
        let items = self.items.lock().unwrap();
        let told = |id: &&str| json!({ "id": id, "kind": items[*id]["kind"] });
        let fetch: Vec<_> = fetch.iter().map(told).collect();
        let told = answer(json!({ "fetch": fetch, "stop": stop, "forget": ["old"] }));
        self.told.lock().unwrap().push_back(told);
        self.news.notify_waiters();
    }

    fn task(&self, id: &str, does: &str) {
        let task = json!({
            "id": id,
            "message": { "text": does },
            "session": { "kind": "new", "stored": false },
            "limits": { "timeoutMs": 60_000 },
        });
        self.item(id, json!({ "kind": "agent", "task": task }));
    }

    fn item(&self, id: &str, item: Value) {
        self.items.lock().unwrap().insert(id.into(), item);
    }

    fn asked(&self, what: &str) -> Vec<Value> {
        let asked = self.asked.lock().unwrap();
        let asked = asked.iter().filter(|(asked, _)| asked == what);
        asked.map(|(_, body)| body.clone()).collect()
    }

    fn answer(&self, what: &str, id: &str, body: Value, answer: Value) -> Response {
        let key = format!("{what} {id}");
        let too_much = self.strict.load(Ordering::SeqCst) && body["heard"].is_object();
        self.asked.lock().unwrap().push((key.clone(), body));
        if too_much {
            let refused = json!({ "error": "Bad request" });
            return (StatusCode::BAD_REQUEST, Json(refused)).into_response();
        }
        if self.over.lock().unwrap().iter().any(|over| *over == key) {
            let over = json!({ "error": "It is over", "code": "flow_cut" });
            return (StatusCode::GONE, Json(over)).into_response();
        }
        let mut lost = self.lost.lock().unwrap();
        if let Some(at) = lost.iter().position(|lost| *lost == key) {
            lost.remove(at);
            return StatusCode::BAD_GATEWAY.into_response();
        }
        Json(answer).into_response()
    }
}

type At = State<Arc<Server>>;

/// To a question (`Taken`), with what `told` does not say.
fn answer(told: Value) -> Value {
    let mut answer = json!({
        "fetch": [], "stop": [], "forget": [], "awake": false,
        "flows": [{ "flow": "submission", "background": false }],
        "voices": [{
            "name": "en_US-joe-medium", "revision": "r", "size": 1, "sha256": "00", "rate": 22_050,
            "scales": [0.6, 1.0, 0.8],
        }],
    });
    let told = told.as_object().unwrap().clone();
    answer.as_object_mut().unwrap().extend(told);
    answer
}

fn routes(server: Arc<Server>) -> Router {
    let take = async |State(server): At, headers: HeaderMap, Json(body): Json<Value>| {
        let is_pc = headers["x-studyaid-computer"] == PC.to_string().as_str();
        let copied = server.copied.load(Ordering::SeqCst);
        assert!(is_pc || copied);
        server.asked.lock().unwrap().push(("take".into(), body));
        if server.down.load(Ordering::SeqCst) {
            return StatusCode::BAD_GATEWAY.into_response();
        }
        if is_pc && copied {
            let newer = json!({ "error": "Another one asked after it" });
            return (StatusCode::CONFLICT, Json(newer)).into_response();
        }
        loop {
            let news = server.news.notified();
            if let Some(told) = server.told.lock().unwrap().pop_front() {
                return Json(told).into_response();
            }
            // As the real one does past its hold, sooner.
            if timeout(Duration::from_millis(500), news).await.is_err() {
                return Json(answer(json!({}))).into_response();
            }
        }
    };
    let item = async |State(server): At,
                      Path((id, what)): Path<(String, String)>,
                      Json(body): Json<Value>| {
        let item = server.items.lock().unwrap().get(&id).cloned();
        let answer = if what == "fetch" {
            item.unwrap()
        } else {
            Value::Null
        };
        server.answer(&what, &id, body, answer)
    };
    let goodbye = async |State(server): At| server.answer("goodbye", "", Value::Null, Value::Null);
    Router::new()
        .route("/api/work/take", post(take))
        .route("/api/work/computer", delete(goodbye))
        .route("/api/work/{id}/{what}", post(item))
        .route("/api/flows", get(async || Json(json!([]))))
        .with_state(server)
}

struct Set {
    server: Arc<Server>,
    worker: Arc<Worker>,
    jobs: Arc<BackgroundJobs>,
    secrets: Arc<FakeSecrets>,
    /// How many times the voices were to come.
    fetched: Arc<AtomicUsize>,
    there: watch::Sender<Option<String>>,
    following: JoinHandle<()>,
    log: PathBuf,
}

async fn set() -> Set {
    let server = Arc::new(Server::default());
    let (backend, _) = studyaid(routes(server.clone())).await;
    let cwd = std::env::temp_dir().join(format!("nexus-test-{}", Uuid::new_v4()));
    let script = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/studyaid-runner.mjs"
    );
    let reachable = Arc::new(AtomicBool::new(true));
    let runner = Runner::new("node".into(), script.into(), cwd.clone(), reachable);
    let secrets = Arc::new(FakeSecrets::default());
    secrets.set(ID, &PC.to_string()).unwrap();
    let fetched = Arc::new(AtomicUsize::new(0));
    let times = fetched.clone();
    let worker = Worker::new(
        backend,
        Arc::new(runner),
        voice(&cwd),
        move || {
            times.fetch_add(1, Ordering::SeqCst);
        },
        draw(),
        secrets.clone(),
    );
    let worker = Arc::new(worker);
    let (there, server_is) = watch::channel(Some("here".to_string()));
    let jobs = Arc::new(BackgroundJobs::default());
    let following = tokio::spawn({
        let (worker, jobs) = (worker.clone(), jobs.clone());
        async move { worker.follow(&jobs, server_is).await }
    });
    Set {
        server,
        worker,
        jobs,
        secrets,
        fetched,
        there,
        following,
        log: cwd.join("asked.log"),
    }
}

async fn until(what: &str, is: impl Fn() -> bool) {
    for _ in 0..200 {
        if is() {
            return;
        }
        sleep(Duration::from_millis(50)).await;
    }
    panic!("never: {what}")
}

impl Set {
    fn log(&self) -> String {
        std::fs::read_to_string(&self.log).unwrap_or_default()
    }

    /// Until the script was asked that.
    async fn logged(&self, what: &str) {
        let is = || self.log().lines().any(|line| line.starts_with(what));
        until(what, is).await;
    }

    async fn result(&self, id: &str) -> Value {
        let what = format!("result {id}");
        until(&what, || !self.server.asked(&what).is_empty()).await;
        self.server.asked(&what).pop().unwrap()
    }

    /// The last question.
    fn question(&self) -> Value {
        self.server.asked("take").pop().unwrap_or_default()
    }
}

impl Drop for Set {
    fn drop(&mut self) {
        self.following.abort();
    }
}

#[test]
fn an_item_goes_from_its_fetch_to_its_result_though_answers_are_lost() {
    block_on(async {
        let set = set().await;
        set.server.task("one", "answer");
        let lost = ["fetch one", "said one", "result one"];
        set.server.lost.lock().unwrap().extend(lost);
        set.server.tell(&["one"], &[]);
        until("the result, twice", || {
            set.server.asked("result one").len() == 2
        })
        .await;

        // Whose Claude this is, read before it is given anything; never the email.
        let fetched = set.server.asked("fetch one");
        assert_eq!(fetched, vec![json!({ "claude": "a".repeat(64) }); 2]);
        // Said in order, each part as it was when it is sent again, and the last with the result.
        let mut parts = BTreeMap::new();
        for sent in [set.server.asked("said one"), set.server.asked("result one")].concat() {
            let events = sent["events"].clone();
            let before = parts.insert(sent["part"].as_u64().unwrap(), events.clone());
            assert!(before.is_none_or(|before| before == events));
        }
        let said: Vec<_> = parts.values().flat_map(|e| e.as_array().unwrap()).collect();
        let activity = json!({ "event": "activity", "data": { "step": 1, "tool": null } });
        let reply = json!({ "event": "delta", "data": { "text": "Hello, Rio" } });
        assert_eq!(said, [&activity, &reply]);
        let result = set.result("one").await["result"].clone();
        assert_eq!(result["outcome"]["blocks"], json!(["Hello, Rio"]));

        // In hand until the server had it, and no longer.
        let held = |question: &Value| question["inHand"] == json!(["one"]);
        assert!(set.server.asked("take").iter().any(held));
        until("nothing in hand", || set.question()["inHand"] == json!([])).await;
        // What else it was told: the copies nobody goes on with, and what would be cut by leaving.
        set.logged("forget old").await;
        // Said until it says that it did.
        until("it says what it forgot", || {
            let asked = set.server.asked("take");
            asked.iter().any(|q| q["forgotten"] == json!(["old"]))
        })
        .await;
        let asked = set.server.asked("take");
        let when: Vec<_> = asked.iter().map(|q| q["asked"].as_i64().unwrap()).collect();
        assert!(when.is_sorted_by(|one, next| one < next), "{when:?}");
        let submission = FlowInfo {
            flow: "submission".into(),
            background: false,
        };
        assert_eq!(set.worker.flows(), [submission]);
        assert_eq!(set.jobs.status(Job::Studyaid, 0).state, JobState::Ok);
    });
}

/// RF-35: what is to hear and to say is done by who does it here, which the server learns beforehand; what this PC cannot do
/// it says, and what nobody wants any more gets no answer.
#[test]
fn a_recording_is_heard_and_what_this_pc_cannot_say_it_tells() {
    block_on(async {
        let set = set().await;
        // Half a second of it, in 16 bits at 16 kHz.
        let mut wav = Cursor::new(Vec::new());
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 16_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::new(&mut wav, spec).unwrap();
        (0..8_000).for_each(|_| writer.write_sample(1_000i16).unwrap());
        writer.finalize().unwrap();
        let audio = BASE64.encode(wav.into_inner());
        let hear = json!({ "kind": "hear", "language": "en-US", "prompt": "She don't like it.", "audio": audio });
        set.server.item("heard", hear.clone());
        let turn = json!({ "voice": "en_US-joe-medium", "sentences": [[1, 5, 2]] });
        let say = json!({ "kind": "say", "ahead": false, "engine": "piper", "sounds": [[turn]] });
        set.server.item("said", say);
        set.server
            .item("ready", json!({ "kind": "prepare", "what": "hear" }));
        set.server.tell(&["heard", "said", "ready"], &[]);

        let words =
            json!([{ "word": "I", "probability": 0.75 }, { "word": " goed", "probability": 0.5 }]);
        let heard = json!({ "model": "small", "words": words, "pauses": 1, "speech": { "from": 0.0, "to": 0.5 } });
        assert_eq!(
            set.result("heard").await,
            json!({ "kind": "hear", "heard": heard })
        );
        assert_eq!(
            set.result("said").await,
            json!({ "kind": "say", "sounds": null })
        );
        assert_eq!(set.result("ready").await, json!({ "kind": "prepare" }));
        // Whose Claude this is matters only to an agent.
        assert_eq!(set.server.asked("fetch heard"), [json!({})]);
        let can =
            json!({ "qwen": null, "piper": [], "whisper": { "model": "small", "card": false } });
        assert!(set.server.asked("take").iter().all(|q| q["can"] == can));
        // The same voices, told at each answer, are fetched once.
        assert!(set.server.asked("take").len() > 1);
        assert_eq!(set.fetched.load(Ordering::SeqCst), 1);

        // What the server refuses of what was heard is not offered here again: to it, this PC cannot.
        set.server.strict.store(true, Ordering::SeqCst);
        set.server.item("looped", hear);
        set.server.tell(&["looped"], &[]);
        until("the refused one is told", || {
            set.server.asked("result looped").len() == 2
        })
        .await;
        assert_eq!(
            set.server.asked("result looped")[1],
            json!({ "kind": "hear", "heard": null })
        );
    });
}

#[test]
fn several_run_at_once_and_what_is_stopped_says_what_it_cost() {
    block_on(async {
        let set = set().await;
        set.server.task("long", "hang");
        set.server.task("short", "answer");
        set.server.tell(&["long", "short"], &[]);
        assert_eq!(
            set.result("short").await["result"]["outcome"]["kind"],
            "done"
        );
        set.logged("long in").await;
        // Told again, as when an answer was lost: it runs once.
        set.server.tell(&["long"], &["long"]);
        let stopped = set.result("long").await;
        assert_eq!(stopped["result"]["outcome"], json!({ "kind": "stopped" }));
        let said = set.server.asked("take");
        let stopping = |question: &Value| question["stopping"] == json!(["long"]);
        assert!(said.iter().any(stopping), "the server is not told twice");
        assert_eq!(set.log().matches("long in").count(), 1);
    });
}

#[test]
fn what_the_server_no_longer_wants_stops_here_and_so_does_all_when_it_is_gone() {
    block_on(async {
        let set = set().await;
        for id in ["over", "left"] {
            set.server.task(id, "hang");
        }
        set.server.over.lock().unwrap().push("said over");
        set.server.tell(&["over"], &[]);
        set.logged("over stopped").await;
        assert!(set.server.asked("result over").is_empty());

        // Signed out, or the module off.
        set.server.tell(&["left"], &[]);
        set.logged("left in").await;
        set.there.send_replace(None);
        set.logged("left stopped").await;
        assert!(set.worker.flows().is_empty());
        sleep(Duration::from_millis(600)).await;
        let asked = set.server.asked("take").len();
        sleep(Duration::from_millis(600)).await;
        assert_eq!(set.server.asked("take").len(), asked, "it asks nobody");
    });
}

#[test]
fn one_whose_id_another_computer_has_gives_up_what_it_had_and_goes_on_with_a_new_one() {
    block_on(async {
        let set = set().await;
        set.server.task("old", "hang");
        set.server.tell(&["old"], &[]);
        set.logged("old in").await;
        set.server.copied.store(true, Ordering::SeqCst);
        set.logged("old stopped").await;
        let kept = || set.secrets.get(ID).unwrap().unwrap();
        until("another id", || kept() != PC.to_string()).await;
        let id = kept();

        set.server.task("new", "answer");
        set.server.tell(&["new"], &[]);
        let result = set.result("new").await;
        assert_eq!(result["result"]["outcome"]["kind"], "done");
        assert_eq!(kept(), id, "once");
    });
}

#[test]
fn a_process_that_dies_fails_its_tasks_and_the_next_one_has_another() {
    block_on(async {
        let set = set().await;
        for (id, does) in [("other", "hang"), ("dies", "die"), ("next", "answer")] {
            set.server.task(id, does);
        }
        set.server.tell(&["other"], &[]);
        set.logged("other in").await;
        set.server.tell(&["dies"], &[]);
        for id in ["other", "dies"] {
            let outcome = set.result(id).await["result"]["outcome"].clone();
            assert_eq!(
                (&outcome["kind"], &outcome["code"]),
                (&json!("failed"), &json!("sdk_error"))
            );
        }
        set.server.tell(&["next"], &[]);
        assert_eq!(
            set.result("next").await["result"]["outcome"]["kind"],
            "done"
        );
        let log = set.log();
        let process = |id: &str| {
            let mut lines = log.lines();
            let line = lines.find(|line| line.starts_with(&format!("{id} in ")));
            line.unwrap().rsplit(' ').next().unwrap().to_string()
        };
        assert_eq!(process("other"), process("dies"));
        assert_ne!(process("dies"), process("next"));
    });
}

#[test]
fn a_server_that_is_down_is_asked_again_and_leaving_is_said() {
    block_on(async {
        let set = set().await;
        set.server.down.store(true, Ordering::SeqCst);
        let state = || set.jobs.status(Job::Studyaid, 0).state;
        until("it fails", || state() == JobState::Failing).await;
        set.server.down.store(false, Ordering::SeqCst);
        // Retry now, of the Sync view.
        assert!(set.jobs.retry_and_wait(Job::Studyaid).await);
        until("it is well", || state() == JobState::Ok).await;

        set.worker.leave().await;
        assert_eq!(set.server.asked("goodbye ").len(), 1);
        sleep(Duration::from_millis(600)).await;
        let asked = set.server.asked("take").len();
        sleep(Duration::from_millis(600)).await;
        assert_eq!(set.server.asked("take").len(), asked, "it asks no more");
    });
}

#[test]
fn quitting_asks_only_for_what_would_be_lost() {
    let flow = |name: &str, background: bool| FlowInfo {
        flow: name.into(),
        background,
    };
    assert_eq!(cut_by_quitting(&[]), None);
    let others = [flow("tutor-turn", false), flow("agent-work", true)];
    assert_eq!(cut_by_quitting(&others), None);
    assert_eq!(cut_by_quitting(&[flow("close", false)]), Some(Cut::Close));
    let both = [flow("revision", false), flow("submission", false)];
    assert_eq!(cut_by_quitting(&both), Some(Cut::Submission));
}
