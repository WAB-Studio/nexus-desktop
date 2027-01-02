//! This PC as a computer that takes studyAid's work (`app/shared/work.ts`): it asks the server what there is, fetches
//! each item, has it done and returns its result. What is asked and why is the server's, and doing it is the runner's.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::de::{DeserializeOwned, IgnoredAny};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{App, AppHandle, Manager, Runtime};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::sync::{Mutex as Turn, OnceCell, watch};
use tokio::task::JoinSet;
use tokio::time::{Instant, sleep, timeout};
use uuid::Uuid;

use super::{draw, runtime};
use crate::adapters::claude::runner::{Callback, NOBODY, Runner, Said, result, stopped};
use crate::adapters::studyaid::proxy::{Draw, Proxy};
use crate::adapters::studyaid::{Backend, StudyAidError, Verb};
use crate::adapters::windows::pc;
use crate::core::background::{BackgroundJobs, Job};
use crate::ports::SecretStore;
use crate::{adapters, updater};

/// The server's `COMPUTER_HEADER`.
const COMPUTER_HEADER: &str = "x-studyaid-computer";
/// Where this installation's id is.
const ID: &str = "studyaid.computer";
/// More than the server holds a question (`HOLD_MS`): past it the connection is dead, as when the PC changed network.
const HELD: Duration = Duration::from_secs(40);
/// An item or a result may carry documents and images.
const UPLOAD: Duration = Duration::from_secs(3 * 60);
/// How often what an agent writes is sent (`SAY_MS`).
const SAY: Duration = Duration::from_millis(150);
const FIRST_RETRY: Duration = Duration::from_secs(1);
const MAX_RETRY: Duration = Duration::from_secs(10);
/// Only an update or another account helps: asked now and then.
const SETTLED_RETRY: Duration = Duration::from_secs(60);
/// Past it the server has cut whatever this PC had (`LEASE_MS`).
const LEASE: Duration = Duration::from_secs(10 * 60);
/// How old what is known of whose Claude this is may be: to ask for work, and to fetch it.
const KNOWN: Duration = Duration::from_secs(30 * 60);
const JUST_READ: Duration = Duration::from_secs(5);
const GOODBYE: Duration = Duration::from_secs(2);

/// A flow that depends on this PC.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
pub struct FlowInfo {
    /// Its name (`app/shared/flows.ts`).
    pub flow: String,
    /// Nobody waits for it.
    pub background: bool,
}

/// What the server answers a question.
#[derive(Deserialize)]
struct Taken {
    fetch: Vec<String>,
    stop: Vec<String>,
    forget: Vec<String>,
    flows: Vec<FlowInfo>,
    /// The student is using studyAid from another device, which needs this PC on.
    awake: bool,
}

pub struct Worker {
    backend: Arc<Backend>,
    runner: Arc<Runner>,
    draw: Mutex<Option<Draw>>,
    proxy: OnceCell<Arc<Proxy>>,
    secrets: Arc<dyn SecretStore>,
    id: Mutex<Uuid>,
    name: String,
    /// When the last question was asked, in ms, and what its answer said to forget.
    asked: AtomicI64,
    forgotten: Mutex<Vec<String>>,
    /// What it was told to fetch until the server has its result, each with whether it is to stop.
    in_hand: Mutex<BTreeMap<String, watch::Sender<bool>>>,
    /// Whose Claude this is (`ClaudeOf`), and when it was read.
    claude: Turn<Option<(String, Instant)>>,
    flows: watch::Sender<Vec<FlowInfo>>,
    /// This start's update may still close Nexus (`updater::settled`): the server is told that nobody is signed in to
    /// Claude, and starts nothing by itself. What the student asks for is done.
    may_close: AtomicBool,
    /// Nexus is quitting: no more questions.
    leaving: AtomicBool,
}

/// Needs the backend, Claude, the secrets and the background jobs.
pub fn setup(app: &App) {
    let handle = app.handle().clone();
    let draw: Draw = Box::new(move |drawing| {
        let app = handle.clone();
        Box::pin(async move { draw::picture(&app, drawing).await })
    });
    let worker = Arc::new(Worker::new(
        app.state::<Arc<Backend>>().inner().clone(),
        app.state::<Arc<Runner>>().inner().clone(),
        draw,
        app.state::<Arc<dyn SecretStore>>().inner().clone(),
    ));
    app.manage(worker.clone());
    worker.may_close.store(true, Ordering::SeqCst);
    let (handle, starting) = (app.handle().clone(), worker.clone());
    tauri::async_runtime::spawn(async move {
        updater::settled(&handle).await;
        starting.may_close.store(false, Ordering::SeqCst);
    });
    let (handle, mut flows) = (app.handle().clone(), worker.flows.subscribe());
    tauri::async_runtime::spawn(async move {
        while flows.changed().await.is_ok() {
            crate::tray::refresh(&handle);
        }
    });
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let jobs = app.state::<BackgroundJobs>();
        worker.follow(&jobs, runtime::watch(&app)).await;
    });
}

/// This installation's, the same at every start: to the server, a Nexus that starts again is the same computer with
/// nothing in hand. It is with the secrets, which the backup never takes to another PC: two with one id would cut each
/// other's work.
fn id(secrets: &dyn SecretStore) -> Uuid {
    let kept = secrets.get(ID).ok().flatten();
    kept.and_then(|id| Uuid::parse_str(&id).ok())
        .unwrap_or_else(|| new_id(secrets))
}

fn new_id(secrets: &dyn SecretStore) -> Uuid {
    let id = Uuid::new_v4();
    if let Err(e) = secrets.set(ID, &id.to_string()) {
        log::warn!("studyAid: this computer's id not kept: {e}");
    }
    id
}

impl Worker {
    pub fn new(
        backend: Arc<Backend>,
        runner: Arc<Runner>,
        draw: Draw,
        secrets: Arc<dyn SecretStore>,
    ) -> Self {
        let name = gethostname::gethostname().to_string_lossy().into_owned();
        Self {
            backend,
            runner,
            draw: Mutex::new(Some(draw)),
            proxy: OnceCell::new(),
            id: Mutex::new(id(secrets.as_ref())),
            secrets,
            name,
            asked: AtomicI64::default(),
            forgotten: Mutex::default(),
            in_hand: Mutex::default(),
            claude: Turn::default(),
            flows: watch::Sender::default(),
            may_close: AtomicBool::new(false),
            leaving: AtomicBool::new(false),
        }
    }

    /// What an update or a quit would cut, as the server last said.
    pub fn flows(&self) -> Vec<FlowInfo> {
        self.flows.borrow().clone()
    }

    /// For as long as Nexus runs. `server`: the address of the one to work for, `None` while there is none.
    pub async fn follow(
        self: &Arc<Self>,
        jobs: &BackgroundJobs,
        mut server: watch::Receiver<Option<String>>,
    ) {
        log::info!("studyAid: work loop started");
        loop {
            let there = server.borrow_and_update().is_some();
            // Dropped with its server: what runs stops, and Claude with it.
            let mut items = JoinSet::new();
            tokio::select! {
                biased;
                changed = server.changed() => if changed.is_err() {
                    return;
                },
                () = self.work(&mut items, jobs), if there => {}
            }
            self.drop_all();
        }
    }

    fn drop_all(&self) {
        self.in_hand.lock().unwrap().clear();
        self.now_depend(Vec::new());
    }

    fn now_depend(&self, flows: Vec<FlowInfo>) {
        self.flows.send_if_modified(|was| {
            let changed = *was != flows;
            *was = flows;
            changed
        });
    }

    /// One question after another, and what each answers under way.
    async fn work(self: &Arc<Self>, items: &mut JoinSet<()>, jobs: &BackgroundJobs) {
        let mut wait = FIRST_RETRY;
        // Whether the last try went well, for the Sync view: it is told when that changes.
        let mut well = None;
        loop {
            if self.leaving.load(Ordering::SeqCst) {
                return std::future::pending().await;
            }
            let answer = tokio::select! {
                answer = self.take() => answer,
                () = jobs.wait(Job::Studyaid, Duration::MAX) => {
                    well = None;
                    // The question may be held: whether the server answers is known at once.
                    match self.backend.read::<IgnoredAny>("/api/flows").await {
                        Ok(_) => {
                            jobs.attempted_with(Job::Studyaid, None, None);
                            continue;
                        }
                        Err(e) => Err(e),
                    }
                }
            };
            while items.try_join_next().is_some() {}
            let error = match answer {
                Ok(told) => {
                    if well.replace(true) != Some(true) {
                        jobs.attempted_with(Job::Studyaid, None, None);
                    }
                    wait = FIRST_RETRY;
                    self.hear(told, items);
                    continue;
                }
                Err(e) => e,
            };
            // Another Nexus asks with this id too, as in a copied Windows: this one takes another.
            if matches!(error, StudyAidError::Refused { status: 409, .. }) {
                log::warn!("studyAid: another computer has this one's id: it takes a new one");
                items.abort_all();
                self.drop_all();
                *self.id.lock().unwrap() = new_id(self.secrets.as_ref());
                continue;
            }
            let settled = !passes(&error);
            if settled {
                items.abort_all();
                self.drop_all();
                wait = SETTLED_RETRY;
            }
            if well.replace(false) != Some(false) {
                jobs.attempted_with(Job::Studyaid, Some(&error.into()), Some(wait));
            }
            jobs.wait(Job::Studyaid, wait).await;
            wait = (wait * 2).min(MAX_RETRY);
        }
    }

    async fn take(&self) -> Result<Taken, StudyAidError> {
        let claude = match self.may_close.load(Ordering::SeqCst) {
            true => NOBODY.into(),
            false => self.whose(KNOWN).await,
        };
        // Always later than the one before, though the clock goes back.
        let now = chrono::Utc::now().timestamp_millis();
        let asked = now.max(self.asked.load(Ordering::SeqCst) + 1);
        self.asked.store(asked, Ordering::SeqCst);
        let question = {
            let in_hand = self.in_hand.lock().unwrap();
            let stopping = in_hand.iter().filter(|(_, stop)| *stop.borrow());
            let stopping: Vec<_> = stopping.map(|(id, _)| id).collect();
            let all: Vec<_> = in_hand.keys().collect();
            let forgotten = self.forgotten.lock().unwrap();
            json!({
                "name": self.name,
                "claude": claude,
                "asked": asked,
                "inHand": all,
                "stopping": stopping,
                "forgotten": *forgotten,
            })
        };
        self.post("take", &question, HELD).await
    }

    fn hear(self: &Arc<Self>, told: Taken, items: &mut JoinSet<()>) {
        *self.forgotten.lock().unwrap() = told.forget.clone();
        self.runner.forget(told.forget);
        self.now_depend(told.flows);
        if told.awake {
            pc::stay_awake();
        }
        let mut in_hand = self.in_hand.lock().unwrap();
        for id in told.stop {
            if let Some(stop) = in_hand.get(&id) {
                stop.send_replace(true);
            }
        }
        for id in told.fetch {
            let (stop, stops) = watch::channel(false);
            if in_hand.contains_key(&id) {
                continue;
            }
            in_hand.insert(id.clone(), stop);
            let worker = self.clone();
            items.spawn(async move {
                let done = worker.item(&id, stops).await;
                let how = if done.is_some() { "done" } else { "over" };
                log::info!("studyAid: item {id} {how}");
                worker.in_hand.lock().unwrap().remove(&id);
            });
        }
    }

    /// From its fetch until the server has its result; `None` when the server no longer wants it.
    async fn item(&self, id: &str, stop: watch::Receiver<bool>) -> Option<()> {
        let claude = self.whose(JUST_READ).await;
        let task: Value = self.ask(id, "fetch", &json!({ "claude": claude })).await?;
        let (say, mut heard) = unbounded_channel();
        // Refused halfway, the agent stops.
        let (result, (part, events)) =
            tokio::try_join!(async { Ok(self.run(id, task, stop, say).await) }, async {
                self.say(id, &mut heard).await.ok_or(())
            },)
            .ok()?;
        let result = json!({ "part": part, "events": events, "result": result });
        self.ask::<IgnoredAny>(id, "result", &result).await?;
        Some(())
    }

    /// Sends what the agent writes, a part after another, and answers the last one, which goes with the result.
    async fn say(
        &self,
        id: &str,
        heard: &mut UnboundedReceiver<Said>,
    ) -> Option<(u32, Vec<Value>)> {
        let mut part = 1;
        while let Some(said) = heard.recv().await {
            let mut events = Vec::new();
            join(&mut events, said);
            let all = async {
                while let Some(said) = heard.recv().await {
                    join(&mut events, said);
                }
            };
            if timeout(SAY, all).await.is_ok() {
                return Some((part, events));
            }
            let said = json!({ "part": part, "events": events });
            self.ask::<IgnoredAny>(id, "said", &said).await?;
            part += 1;
        }
        Some((part, Vec::new()))
    }

    async fn run(
        &self,
        id: &str,
        task: Value,
        mut stop: watch::Receiver<bool>,
        say: UnboundedSender<Said>,
    ) -> Value {
        let started = chrono::Utc::now();
        let not_run = |outcome: Value| result(started, None, outcome);
        let proxy = tokio::select! {
            biased;
            () = stopped(&mut stop) => return not_run(json!({ "kind": "stopped" })),
            proxy = self.proxy() => match proxy {
                Ok(proxy) => proxy,
                Err(e) => {
                    log::warn!("studyAid: the agents' way to the server did not open: {:?}", e.kind());
                    let message = "the local proxy did not open";
                    return not_run(json!({ "kind": "failed", "code": "sdk_error", "message": message }));
                }
            },
        };
        let back = Callback {
            base: &proxy.base,
            key: &proxy.key,
        };
        let mut result = self.runner.run(task, back, stop, &say).await;
        let outcome = &mut result["outcome"];
        if let Some(why) = proxy.failure(id)
            && outcome["code"] == "tools_unavailable"
        {
            let said = outcome["message"].as_str().unwrap_or_default();
            outcome["message"] = format!("{said} ({why})").into();
        }
        result
    }

    async fn proxy(&self) -> Result<&Arc<Proxy>, std::io::Error> {
        let serve = || async {
            let draw = self.draw.lock().unwrap().take();
            let draw = draw.ok_or_else(|| std::io::Error::other("it failed before"))?;
            Proxy::serve(self.backend.clone(), draw).await
        };
        self.proxy.get_or_try_init(serve).await
    }

    /// Whose Claude this is, read again when what is known is older than `at_most`.
    async fn whose(&self, at_most: Duration) -> String {
        let mut known = self.claude.lock().await;
        if let Some((claude, at)) = &*known
            && at.elapsed() < at_most
        {
            return claude.clone();
        }
        let claude = self.runner.whose().await;
        *known = Some((claude.clone(), Instant::now()));
        claude
    }

    /// Tells the server something of an item until it answers; `None` when it no longer wants it, or cannot any more.
    async fn ask<T: DeserializeOwned>(&self, id: &str, what: &str, body: &Value) -> Option<T> {
        let (started, mut wait) = (Instant::now(), FIRST_RETRY);
        loop {
            match self.post(&format!("{id}/{what}"), body, UPLOAD).await {
                Ok(answer) => return Some(answer),
                Err(e) if !passes(&e) || started.elapsed() > LEASE => {
                    log::info!("studyAid: {what} of item {id} not taken: {e}");
                    return None;
                }
                Err(_) => sleep(wait).await,
            }
            wait = (wait * 2).min(MAX_RETRY);
        }
    }

    async fn post<T: DeserializeOwned>(
        &self,
        what: &str,
        body: &Value,
        limit: Duration,
    ) -> Result<T, StudyAidError> {
        self.request(Verb::Post, what, Some(body), limit).await
    }

    async fn request<T: DeserializeOwned>(
        &self,
        verb: Verb,
        what: &str,
        body: Option<&Value>,
        limit: Duration,
    ) -> Result<T, StudyAidError> {
        let fill = |request: reqwest::RequestBuilder| {
            let request = request
                .timeout(limit)
                .header(COMPUTER_HEADER, self.id.lock().unwrap().to_string());
            match body {
                Some(body) => request.json(body),
                None => request,
            }
        };
        let path = format!("/api/work/{what}");
        let answer = self.backend.whole(verb.into(), &path, fill).await?;
        let text = answer.accepted()?.json_text()?;
        serde_json::from_str(&text).map_err(|_| StudyAidError::Failed)
    }

    /// Goodbye: what it had is given up at once, instead of a minute and a half later.
    pub async fn leave(&self) {
        self.leaving.store(true, Ordering::SeqCst);
        let gone = self.request::<IgnoredAny>(Verb::Delete, "computer", None, GOODBYE);
        if let Err(e) = gone.await {
            log::info!("studyAid: no goodbye: {e}");
        }
    }
}

/// Whether asking again may help: the network or a deploy, and not what the server refuses.
fn passes(error: &StudyAidError) -> bool {
    use StudyAidError::{Failed, Restarting, Unreachable};
    matches!(error, Unreachable | Restarting | Failed)
}

/// More of a reply goes with what was just said of it.
fn join(events: &mut Vec<Value>, (event, data): Said) {
    if event == "delta"
        && let Some(last) = events.last_mut()
        && last["event"] == "delta"
        && let (Value::String(text), Some(more)) =
            (&mut last["data"]["text"], data["text"].as_str())
    {
        text.push_str(more);
        return;
    }
    events.push(json!({ "event": event, "data": data }));
}

/// What the student loses, or waits for longer, if Nexus ends now.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Cut {
    /// It records nothing: they send it again.
    Submission,
    /// The next start of Nexus goes on with it.
    Close,
}

pub fn cut_by_quitting(flows: &[FlowInfo]) -> Option<Cut> {
    let any = |names: &[&str]| flows.iter().any(|f| names.contains(&f.flow.as_str()));
    match () {
        () if any(&["submission"]) => Some(Cut::Submission),
        () if any(&["revision", "close"]) => Some(Cut::Close),
        () => None,
    }
}

/// The flows that depend on this PC now.
pub fn under_way<R: Runtime>(app: &AppHandle<R>) -> Vec<FlowInfo> {
    (app.try_state::<Arc<Worker>>()).map_or_else(Vec::new, |worker| worker.flows())
}

/// Nexus ends: nothing is asked any more, and the server knows.
pub fn say_goodbye(app: &AppHandle) {
    if runtime::ready(app)
        && let Some(worker) = app.try_state::<Arc<Worker>>()
    {
        adapters::wait(worker.leave());
    }
}
