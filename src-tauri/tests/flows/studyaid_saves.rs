//! RF-34: no edit of the student's is lost, and none goes over another computer's. The server is a fake one that keeps
//! files by version, as the real one does.

use std::collections::BTreeMap;
use std::path::{Path as File, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use nexus_lib::adapters::store::{KEY_NAME, SqlCipherStore};
use nexus_lib::adapters::studyaid::{Backend, StudyAidError};
use nexus_lib::adapters::studyaid_store::Change;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::modules::studyaid::saves::{Edit, FileOf, Keep, OpenedFile, UnsavedFile, Unsent};
use nexus_lib::modules::studyaid::unsent::Saves;
use nexus_lib::ports::SecretStore;
use serde_json::{Value, json};
use tauri::async_runtime::{JoinHandle, block_on};
use tokio::sync::{RwLock, mpsc};
use tokio::time::sleep;

use crate::common::FakeSecrets;
use crate::studyaid_backend::studyaid;

const KEY: &str = "7f3c9a0d5e1b2c4f6a8d0e2f4b6c8a0e1d3f5b7c9e0a2c4e6f8b0d2f4a6c8e0a";
const FIRST: &str = "the statement's";

/// studyAid's files, by `<exercise>/<path>`. A version is a text's own, so one may come back.
#[derive(Default)]
struct Server {
    files: Mutex<BTreeMap<String, String>>,
    /// What each write asked to save.
    writes: Mutex<Vec<String>>,
    under_way: AtomicUsize,
    /// Held, no write ends.
    gate: RwLock<()>,
    /// The way to it answers for it.
    down: AtomicBool,
    /// It saves, and its answer is lost.
    deaf: AtomicBool,
    refusal: Mutex<Option<(u16, &'static str)>>,
}

impl Server {
    fn has(&self, file: &str) -> Option<String> {
        self.files.lock().unwrap().get(file).cloned()
    }

    /// Another computer's.
    fn put(&self, file: &str, text: &str) {
        self.files.lock().unwrap().insert(file.into(), text.into());
    }

    fn writes(&self) -> Vec<String> {
        std::mem::take(&mut self.writes.lock().unwrap())
    }
}

fn versioned(path: &str, text: &str) -> Value {
    json!({ "path": path, "content": text, "version": format!("v:{text:.40}:{}", text.len()) })
}

fn said(status: u16, error: &str) -> Response {
    let status = StatusCode::from_u16(status).unwrap();
    (status, Json(json!({ "error": error }))).into_response()
}

async fn read(
    State(server): State<Arc<Server>>,
    Path((exercise, path)): Path<(String, String)>,
) -> Response {
    if server.down.load(Ordering::SeqCst) {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    match server.has(&format!("{exercise}/{path}")) {
        Some(text) => Json(versioned(&path, &text)).into_response(),
        None => said(404, "No such file"),
    }
}

async fn write(
    State(server): State<Arc<Server>>,
    Path((exercise, path)): Path<(String, String)>,
    Json(body): Json<Value>,
) -> Response {
    assert_eq!(server.under_way.fetch_add(1, Ordering::SeqCst), 0);
    sleep(Duration::from_millis(150)).await;
    drop(server.gate.read().await);
    server.under_way.fetch_sub(1, Ordering::SeqCst);
    if server.down.load(Ordering::SeqCst) {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let content = body["content"].as_str().unwrap();
    server.writes.lock().unwrap().push(content.into());
    if let Some((status, error)) = *server.refusal.lock().unwrap() {
        return said(status, error);
    }
    let file = format!("{exercise}/{path}");
    if let Some(text) = server.has(&file) {
        let current = versioned(&path, &text);
        if current["version"] != body["base"] && text != content {
            let conflict =
                json!({ "error": "It changed", "code": "file_conflict", "current": current });
            return (StatusCode::CONFLICT, Json(conflict)).into_response();
        }
    }
    server.put(&file, content);
    if server.deaf.load(Ordering::SeqCst) {
        return StatusCode::GATEWAY_TIMEOUT.into_response();
    }
    Json(json!({ "version": versioned(&path, content)["version"] })).into_response()
}

async fn server() -> (Arc<Server>, Arc<Backend>) {
    let server = Arc::new(Server::default());
    server.put("loops/work.json", FIRST);
    let files = Router::new()
        .route("/api/exercises/{id}/files/{*path}", get(read).put(write))
        .layer(DefaultBodyLimit::disable())
        .with_state(server.clone());
    let (backend, _) = studyaid(files).await;
    (server, backend)
}

fn folder() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nexus-saves-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn store(dir: &File) -> Arc<SqlCipherStore> {
    let secrets = FakeSecrets::default();
    secrets.set(KEY_NAME, KEY).unwrap();
    Arc::new(SqlCipherStore::open(&dir.join("nexus.db"), &secrets).unwrap())
}

/// Nexus's core from a start to its end, over the store in `dir`.
struct Core {
    saves: Arc<Saves>,
    account: Arc<Mutex<Option<String>>>,
    told: mpsc::UnboundedReceiver<Vec<UnsavedFile>>,
    run: JoinHandle<()>,
}

impl Core {
    fn start(dir: &File, backend: &Arc<Backend>) -> Self {
        let account = Arc::new(Mutex::new(Some("ana".to_string())));
        let (tell, told) = mpsc::unbounded_channel();
        let who = account.clone();
        let who = move || who.lock().unwrap().clone();
        let saves = Arc::new(Saves::new(store(dir), backend.clone(), who, tell));
        let run = tauri::async_runtime::spawn(saves.clone().run());
        Self {
            saves,
            account,
            told,
            run,
        }
    }

    fn sign_in(&self, account: Option<&str>) {
        *self.account.lock().unwrap() = account.map(Into::into);
        self.saves.back();
    }

    fn edit(&self, content: &str, version: &Option<String>) {
        self.edit_in("loops", content, version);
    }

    fn edit_in(&self, exercise: &str, content: &str, version: &Option<String>) {
        // As the page says it.
        let edit = json!({
            "exerciseId": exercise,
            "path": "work.json",
            "content": content,
            "version": version,
        });
        let edit: Edit = serde_json::from_value(edit).unwrap();
        self.saves.edit(edit).unwrap();
    }

    /// Of the first file unsent, as the page gets it.
    fn state(&self) -> Option<Unsent> {
        self.saves.unsaved().unwrap().first().map(|file| file.state)
    }

    async fn until(&self, state: Option<Unsent>) {
        for _ in 0..600 {
            if self.state() == state {
                return;
            }
            sleep(Duration::from_millis(10)).await;
        }
        panic!("{:?}, not {state:?}", self.saves.unsaved().unwrap());
    }

    async fn end(self) {
        self.run.abort();
        let _ = self.run.await;
    }
}

fn name(exercise: &str) -> FileOf {
    FileOf {
        exercise_id: exercise.into(),
        path: "work.json".into(),
    }
}

#[test]
fn many_edits_are_one_request_and_the_page_keeps_its_version() {
    block_on(async {
        let (server, backend) = server().await;
        let mut core = Core::start(&folder(), &backend);
        let opened = core.saves.open(name("loops")).await.unwrap();
        assert_eq!(opened.content.as_deref(), Some(FIRST));
        let held = server.gate.write().await;
        for n in 0..30 {
            core.edit(&format!("answer {n}"), &opened.version);
            sleep(Duration::from_millis(5)).await;
        }
        // On screen it is what was written, wherever it is asked for.
        let now = core.saves.open(name("loops")).await.unwrap();
        assert_eq!(now.content.as_deref(), Some("answer 29"));
        assert_eq!(now.version, opened.version);
        drop(held);
        core.until(None).await;
        // The last one, and before it only the one that was under way while the rest came, on a slow PC.
        let writes = server.writes();
        assert_eq!(writes.last().unwrap(), "answer 29");
        assert!(writes.len() <= 2, "{writes:?}");
        // The list was told when it changed, not at each edit.
        assert_eq!(core.told.recv().await.unwrap()[0].state, Unsent::Waiting);
        assert_eq!(core.told.recv().await, Some(vec![]));
        assert!(core.told.try_recv().is_err());

        // Over the core's own save, and while a request is under way: no other computer's.
        let held = server.gate.write().await;
        core.edit("more", &opened.version);
        let flush = core.saves.flush(Some("loops"));
        let typing = async {
            while server.under_way.load(Ordering::SeqCst) == 0 {
                sleep(Duration::from_millis(5)).await;
            }
            core.edit("more and more", &opened.version);
            drop(held);
        };
        assert_eq!(tokio::join!(flush, typing).0, Ok(()));
        core.saves.flush(Some("loops")).await.unwrap();
        assert_eq!(server.writes(), ["more", "more and more"]);
        let read = core.saves.open(name("loops")).await.unwrap();
        assert_eq!(read.version, opened.version);

        // Another computer's save, with nothing written here, is another text.
        server.put("loops/work.json", "from the other");
        let read = core.saves.open(name("loops")).await.unwrap();
        assert_eq!(read.content.as_deref(), Some("from the other"));
        assert_ne!(read.version, opened.version);

        // A new file, with a name that has to be encoded.
        let file = FileOf {
            exercise_id: "loops".into(),
            path: "src/a ñ#50%?.py".into(),
        };
        let new = core.saves.open(file.clone()).await.unwrap();
        assert_eq!((new.content, new.version.clone()), (None, None));
        let content = "x = 1".into();
        let version = new.version;
        let edit = Edit {
            file,
            content,
            version,
        };
        core.saves.edit(edit).unwrap();
        core.saves.flush(None).await.unwrap();
        let saved = server.has("loops/src/a ñ#50%?.py");
        assert_eq!(saved.as_deref(), Some("x = 1"));
    });
}

#[test]
fn with_the_link_down_the_work_waits_and_a_lost_answer_is_no_conflict() {
    block_on(async {
        let (server, backend) = server().await;
        let core = Core::start(&folder(), &backend);
        let version = core.saves.open(name("loops")).await.unwrap().version;
        server.down.store(true, Ordering::SeqCst);
        core.edit("one", &version);
        core.until(Some(Unsent::Retrying)).await;
        let error = core.saves.unsaved().unwrap()[0].error.clone();
        assert_eq!(error, Some(StudyAidError::Restarting));
        let flushed = core.saves.flush(Some("loops")).await;
        assert_eq!(flushed, Err(StudyAidError::Restarting));
        // Another exercise has nothing to wait for.
        assert_eq!(core.saves.flush(Some("another")).await, Ok(()));
        // By itself, before the link is told to be back.
        server.down.store(false, Ordering::SeqCst);
        core.until(None).await;
        assert_eq!(server.writes(), ["one"]);

        // It was saved, and only the answer was lost: what is written next goes over it.
        server.deaf.store(true, Ordering::SeqCst);
        core.edit("two", &version);
        core.until(Some(Unsent::Retrying)).await;
        core.edit("three", &version);
        assert_eq!(server.has("loops/work.json").as_deref(), Some("two"));
        server.deaf.store(false, Ordering::SeqCst);
        core.saves.back();
        core.until(None).await;
        assert_eq!(server.has("loops/work.json").as_deref(), Some("three"));
    });
}

/// What `an_edit_survives_a_killed_nexus` kills: it writes in the store it is given until then.
#[test]
#[ignore = "run by another test"]
fn writes_until_it_is_killed() {
    let Some(dir) = std::env::var_os("NEXUS_KILLED") else {
        return;
    };
    let dir = PathBuf::from(dir);
    block_on(async {
        let (server, backend) = server().await;
        server.deaf.store(true, Ordering::SeqCst);
        let core = Core::start(&dir, &backend);
        let version = core.saves.open(name("loops")).await.unwrap().version;
        core.edit("sent, with no answer", &version);
        core.until(Some(Unsent::Retrying)).await;
        core.edit("the last one written: ñandú", &version);
        std::fs::write(dir.join("written"), version.unwrap()).unwrap();
        sleep(Duration::from_secs(60)).await;
    });
}

#[test]
fn an_edit_survives_a_killed_nexus() {
    let dir = folder();
    let mut nexus = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "studyaid_saves::writes_until_it_is_killed"])
        .args(["--ignored"])
        .env("NEXUS_KILLED", &dir)
        .spawn()
        .unwrap();
    let written = dir.join("written");
    for _ in 0..3000 {
        if written.exists() {
            break;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    nexus.kill().unwrap();
    nexus.wait().unwrap();
    block_on(async {
        let (server, backend) = server().await;
        // As the killed one left it.
        server.put("loops/work.json", "sent, with no answer");
        let core = Core::start(&dir, &backend);
        let opened = core.saves.open(name("loops")).await.unwrap();
        let last = "the last one written: ñandú";
        assert_eq!(opened.content.as_deref(), Some(last));
        assert_eq!(opened.version, std::fs::read_to_string(written).ok());
        core.until(None).await;
        assert_eq!(server.has("loops/work.json").as_deref(), Some(last));
        core.end().await;
        // Nothing left for the next start.
        assert_eq!(store(&dir).unsent_files("ana").unwrap(), []);
    });
}

#[test]
fn a_conflict_waits_for_the_student_with_both_texts() {
    block_on(async {
        for keep in [Keep::Mine, Keep::Theirs] {
            let (server, backend) = server().await;
            let dir = folder();
            let core = Core::start(&dir, &backend);
            let version = core.saves.open(name("loops")).await.unwrap().version;
            server.put("loops/work.json", "from the other");
            core.edit("mine", &version);
            core.until(Some(Unsent::Conflict)).await;
            // The student goes on writing: nothing goes over the other's.
            core.edit("mine, longer", &version);
            let conflict = core.saves.conflict(&name("loops")).unwrap();
            assert_eq!(conflict.mine, "mine, longer");
            assert_eq!(conflict.theirs, "from the other");
            let flushed = core.saves.flush(Some("loops")).await;
            assert!(matches!(
                flushed,
                Err(StudyAidError::Refused { status: 409, .. })
            ));
            core.saves.back();
            sleep(Duration::from_millis(1200)).await;
            assert_eq!(server.writes(), ["mine"]);
            core.end().await;

            // Nexus starts again: the question is still there.
            let core = Core::start(&dir, &backend);
            core.until(Some(Unsent::Conflict)).await;
            let opened = core.saves.resolve(name("loops"), keep).await.unwrap();
            let mine = matches!(keep, Keep::Mine);
            let kept = if mine {
                "mine, longer"
            } else {
                "from the other"
            };
            assert_eq!(opened.content.as_deref(), Some(kept));
            // The editors keep their text only when it is still theirs.
            assert_eq!(opened.version == version, mine);
            core.until(None).await;
            assert_eq!(server.has("loops/work.json").as_deref(), Some(kept));
            core.edit("after it", &opened.version);
            core.saves.flush(None).await.unwrap();
            assert_eq!(server.has("loops/work.json").as_deref(), Some("after it"));
            assert!(core.saves.conflict(&name("loops")).is_err());
        }
    });
}

#[test]
fn what_the_server_does_not_take_is_told_and_kept() {
    block_on(async {
        let (server, backend) = server().await;
        let dir = folder();
        let core = Core::start(&dir, &backend);
        let version = core.saves.open(name("loops")).await.unwrap().version;
        *server.refusal.lock().unwrap() = Some((409, "The exercise is closed"));
        core.edit("too late", &version);
        core.until(Some(Unsent::Refused)).await;
        let message = "The exercise is closed".to_string();
        let refused = StudyAidError::Refused {
            status: 409,
            message,
        };
        let told = core.saves.unsaved().unwrap();
        assert_eq!(told[0].error, Some(refused.clone()));
        core.saves.back();
        sleep(Duration::from_millis(1200)).await;
        assert_eq!(server.writes(), ["too late"], "no use trying by itself");
        assert_eq!(core.saves.flush(Some("loops")).await, Err(refused));
        let still = core.saves.open(name("loops")).await.unwrap();
        assert_eq!(still.content.as_deref(), Some("too late"));
        // The next edit is another try.
        *server.refusal.lock().unwrap() = None;
        core.edit("shorter", &version);
        core.until(None).await;
        assert_eq!(server.has("loops/work.json").as_deref(), Some("shorter"));
        // Discarded, it is gone here; the server, which may no longer have its exercise, is not asked.
        *server.refusal.lock().unwrap() = Some((404, "No such exercise"));
        core.edit("lost", &version);
        core.until(Some(Unsent::Refused)).await;
        let file = core.saves.resolve(name("loops"), Keep::Theirs).await;
        let nothing = OpenedFile {
            content: None,
            version: None,
        };
        assert_eq!(file, Ok(nothing));
        assert_eq!(core.saves.unsaved(), Ok(Vec::new()));
        assert_eq!(server.writes().last().unwrap(), "lost");
        core.end().await;
        let core = Core::start(&dir, &backend);
        assert_eq!(core.saves.unsaved(), Ok(Vec::new()), "nor in the store");
    });
}

#[test]
fn work_unsent_is_only_its_students() {
    // Whose it is: what Supabase's token says, the same through every refresh.
    let secrets = FakeSecrets::default();
    let claims = URL_SAFE_NO_PAD.encode(r#"{"iss":"supabase","sub":"0b9e-ana","email":"a@b.co"}"#);
    let session = json!({ "access_token": format!("e30.{claims}.sign"), "refresh_token": "r", "expires_at": 0, "email": null });
    secrets
        .set("supabase.session", &session.to_string())
        .unwrap();
    let config = SupabaseConfig {
        url: String::new(),
        publishable_key: String::new(),
    };
    let auth = SupabaseAuth::new(config, Arc::new(secrets));
    assert_eq!(auth.person().as_deref(), Some("0b9e-ana"));

    block_on(async {
        let (server, backend) = server().await;
        let dir = folder();
        let core = Core::start(&dir, &backend);
        let version = core.saves.open(name("loops")).await.unwrap().version;
        server.down.store(true, Ordering::SeqCst);
        core.edit("ana's", &version);
        core.until(Some(Unsent::Retrying)).await;
        core.sign_in(None);
        // One that was on its way when she signed out.
        core.edit("ana's last", &version);
        server.down.store(false, Ordering::SeqCst);
        assert_eq!(core.saves.unsaved().unwrap(), []);
        core.sign_in(Some("ben"));
        sleep(Duration::from_millis(1200)).await;
        assert_eq!(core.state(), None);
        let opened = core.saves.open(name("loops")).await.unwrap();
        assert_eq!(opened.content.as_deref(), Some(FIRST));
        core.edit_in("recursion", "ben's", &None);
        core.saves.flush(None).await.unwrap();
        assert_eq!(server.writes(), ["ben's"]);
        core.end().await;

        let core = Core::start(&dir, &backend);
        core.until(None).await;
        assert_eq!(server.has("loops/work.json").as_deref(), Some("ana's last"));
    });
}

#[test]
fn a_large_drawing_is_not_written_whole_at_each_stroke() {
    let changes = [
        ("", "a"),
        ("a", ""),
        ("aaa", "aa"),
        ("ñandú", "ñandó"),
        ("ñ", "ñññ"),
        ("é", "è"),
        ("one two three", "one 2 three"),
    ];
    for (old, new) in changes {
        let change = Change::between(old, new);
        assert_eq!(change.apply(old).as_deref(), Some(new), "{old} → {new}");
    }
    block_on(async {
        let (server, backend) = server().await;
        let dir = folder();
        let core = Core::start(&dir, &backend);
        let image = "x".repeat(6_000_000);
        let drawing = |strokes: usize| {
            let strokes = "[1.5,2.5],".repeat(strokes);
            format!(r#"{{"elements":[{strokes}],"files":{{"a":"{image}"}}}}"#)
        };
        server.put("loops/work.json", &drawing(0));
        let version = core.saves.open(name("loops")).await.unwrap().version;
        let rows = || {
            let db = rusqlite::Connection::open(dir.join("nexus.db")).unwrap();
            db.execute_batch(&format!("PRAGMA key = \"x'{KEY}'\";"))
                .unwrap();
            let sql = "SELECT length(text), length(middle), unsent FROM studyaid_texts JOIN studyaid_files
                       USING (account, exercise, path)";
            db.query_row(sql, [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
                .unwrap()
        };
        let whole = drawing(1).len() as i64;
        for strokes in 1..20 {
            core.edit(&drawing(strokes), &version);
            let kept: (i64, i64, bool) = rows();
            assert_eq!(kept, (whole, 10 * (strokes as i64 - 1), true));
        }
        core.saves.flush(None).await.unwrap();
        // On the server; the next stroke is still only itself.
        assert_eq!(rows(), (whole, 180, false));
        core.edit(&drawing(20), &version);
        assert_eq!(rows(), (whole, 190, true));
        core.end().await;
        let kept = store(&dir).unsent_files("ana").unwrap();
        let text = kept[0].0.change.apply(&kept[0].1);
        assert!(text == Some(drawing(20)));
        assert!(server.has("loops/work.json") == Some(drawing(19)));
    });
}
