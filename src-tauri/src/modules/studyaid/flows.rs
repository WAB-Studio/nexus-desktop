//! What needs the student's Claude (`app/shared/flow.ts`): the server decides each step, the sidecar runs its tasks and
//! `flow.rs` carries them. A flow outlives the page that started it; it ends with its server (`stop_all`).

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{App, AppHandle, Emitter, Manager};
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};
use tokio::sync::{Notify, OnceCell, Semaphore, oneshot, watch};
use uuid::Uuid;

use super::draw;
use super::flow::{Driven, Order, Origin, now_ms};
use crate::adapters::claude::runner::Runner;
use crate::adapters::studyaid::proxy::{Draw, Proxy};
use crate::adapters::studyaid::{Backend, StudyAidError};

/// To every window, all the flows that run (`running`), when one starts or ends.
pub const CHANGED: &str = "studyaid-flows-changed";
/// The pending work the server gives (work.rs); its args are its whole item.
pub const AGENT_WORK: &str = "agent-work";
/// How many tasks nobody waits for run at once.
pub const IN_BACKGROUND: usize = 3;

/// One that runs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowInfo {
    pub id: Uuid,
    /// Its name (`app/shared/flows.ts`); the core knows none.
    pub flow: String,
    /// What it was given: a document's or an image's name or mark, never its bytes. `agent-work` has its whole item.
    pub args: Value,
    /// Started by the core, not by the student.
    pub background: bool,
    pub started_ms: u64,
}

/// To the page. Nothing comes after `Done` or `Failed`.
#[derive(Debug, Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum FlowMessage {
    /// `at_ms`: when it was said, also for one heard again.
    Event {
        at_ms: u64,
        event: String,
        data: Value,
    },
    Done {
        value: Value,
    },
    /// The error it ended with: `Refused`, with the server's status and text.
    Failed(StudyAidError),
}

/// Dropping `orders` ends its loop, and its tasks with it.
struct Running {
    info: FlowInfo,
    /// The server has it: only then it is told of.
    taken: bool,
    orders: UnboundedSender<Order>,
}

type Changed = Box<dyn Fn(Vec<FlowInfo>) + Send + Sync>;

pub struct Flows {
    pub(super) backend: Arc<Backend>,
    pub(super) runner: Arc<Runner>,
    draw: Mutex<Option<Draw>>,
    proxy: OnceCell<Arc<Proxy>>,
    running: Mutex<BTreeMap<Uuid, Running>>,
    /// Room for the tasks nobody waits for.
    pub(super) background: Semaphore,
    changed: Changed,
    /// One ended: there may be room, or more pending work.
    pub ended: Notify,
    /// Until when the student's Claude plan is at its limit: a task's end says it, and the pending work (work.rs), which
    /// waits for it and takes it back.
    pub limit: watch::Sender<Option<DateTime<Utc>>>,
}

/// Needs the backend and Claude.
pub fn setup(app: &App) {
    let handle = app.handle().clone();
    let draw: Draw = Box::new(move |drawing| {
        let app = handle.clone();
        Box::pin(async move { draw::picture(&app, drawing).await })
    });
    let handle = app.handle().clone();
    let changed: Changed = Box::new(move |running| {
        if let Err(e) = handle.emit(CHANGED, running) {
            log::warn!("studyAid's flows not told to the windows: {e}");
        }
        crate::tray::refresh(&handle);
    });
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let runner = app.state::<Arc<Runner>>().inner().clone();
    app.manage(Arc::new(Flows::new(backend, runner, draw, changed)));
}

impl Flows {
    pub fn new(backend: Arc<Backend>, runner: Arc<Runner>, draw: Draw, changed: Changed) -> Self {
        Self {
            backend,
            runner,
            draw: Mutex::new(Some(draw)),
            proxy: OnceCell::new(),
            running: Mutex::default(),
            background: Semaphore::new(IN_BACKGROUND),
            changed,
            ended: Notify::new(),
            limit: watch::Sender::new(None),
        }
    }

    /// Answers once the server took it; a refusal is its error. `args` may hold documents and images, which are not kept.
    pub async fn run(
        self: &Arc<Self>,
        flow: &str,
        args: Value,
        page: Channel<FlowMessage>,
    ) -> Result<FlowInfo, StudyAidError> {
        let taken = self.start(flow, args, Some(page), Origin::Student);
        // Dropped without an answer by `stop_all`.
        taken.await.unwrap_or(Err(StudyAidError::Unreachable))
    }

    /// An item of the pending work. `waited`: the student is waiting for it.
    pub fn work(self: &Arc<Self>, item: Value, waited: bool) {
        drop(self.start(AGENT_WORK, item, None, Origin::Work { waited }));
    }

    fn start(
        self: &Arc<Self>,
        flow: &str,
        args: Value,
        page: Option<Channel<FlowMessage>>,
        origin: Origin,
    ) -> oneshot::Receiver<Result<FlowInfo, StudyAidError>> {
        let info = FlowInfo {
            id: Uuid::new_v4(),
            flow: flow.into(),
            args: without_files(&args),
            background: matches!(origin, Origin::Work { .. }),
            started_ms: now_ms(),
        };
        let (orders, ordered) = unbounded_channel();
        let running = Running {
            info: info.clone(),
            taken: false,
            orders,
        };
        self.running.lock().unwrap().insert(info.id, running);
        let (answer, taken) = oneshot::channel();
        let driven = Driven::new(self.clone(), info, page, origin);
        tauri::async_runtime::spawn(driven.drive(args, ordered, answer));
        taken
    }

    /// All it said so far, then what it says; an error once it no longer runs.
    pub fn watch(&self, id: Uuid, page: Channel<FlowMessage>) -> Result<(), StudyAidError> {
        let running = self.running.lock().unwrap();
        let flow = running.get(&id).filter(|flow| flow.taken);
        flow.and_then(|flow| flow.orders.send(Order::Watch(page)).ok())
            .ok_or(StudyAidError::Failed)
    }

    /// The student's Stop. The flow ends once the server says so.
    pub fn stop(&self, id: Uuid) {
        if let Some(flow) = self.running.lock().unwrap().get(&id) {
            let _ = flow.orders.send(Order::Stop);
        }
    }

    /// Oldest first.
    pub fn running(&self) -> Vec<FlowInfo> {
        let running = self.running.lock().unwrap();
        let taken = running.values().filter(|flow| flow.taken);
        let mut running: Vec<_> = taken.map(|flow| flow.info.clone()).collect();
        running.sort_by_key(|flow| flow.started_ms);
        running
    }

    /// Those that run or are about to: what an update or a quit would cut.
    pub fn under_way(&self) -> Vec<FlowInfo> {
        let running = self.running.lock().unwrap();
        running.values().map(|flow| flow.info.clone()).collect()
    }

    /// The server has it.
    pub(super) fn taken(&self, id: Uuid) {
        if let Some(flow) = self.running.lock().unwrap().get_mut(&id) {
            flow.taken = true;
        }
        (self.changed)(self.running());
    }

    pub(super) fn over(&self, id: Uuid) {
        let flow = self.running.lock().unwrap().remove(&id);
        if flow.is_some_and(|flow| flow.taken) {
            (self.changed)(self.running());
        }
        self.ended.notify_one();
    }

    fn page_gone(&self) {
        for flow in self.running.lock().unwrap().values() {
            let _ = flow.orders.send(Order::PageGone);
        }
    }

    pub fn stop_all(&self) {
        let stopped = std::mem::take(&mut *self.running.lock().unwrap());
        if !stopped.is_empty() {
            log::info!(
                "studyAid: {} flows left, their server is gone",
                stopped.len()
            );
            (self.changed)(Vec::new());
        }
    }

    pub(super) async fn proxy(&self) -> Result<&Arc<Proxy>, std::io::Error> {
        let serve = || async {
            let draw = self.draw.lock().unwrap().take();
            let draw = draw.ok_or_else(|| std::io::Error::other("it failed before"))?;
            Proxy::serve(self.backend.clone(), draw).await
        };
        self.proxy.get_or_try_init(serve).await
    }
}

/// The same with no file in it: what is said of each stays, its name or its type.
fn without_files(args: &Value) -> Value {
    match args {
        Value::Object(fields) => (fields.iter())
            .filter(|(name, _)| *name != "base64")
            .map(|(name, value)| (name.clone(), without_files(value)))
            .collect(),
        Value::Array(items) => items.iter().map(without_files).collect(),
        value => value.clone(),
    }
}

/// What the student loses, or waits for longer, if Nexus ends now (DECISIONS 13).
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

pub fn under_way(app: &AppHandle) -> Vec<FlowInfo> {
    (app.try_state::<Arc<Flows>>()).map_or_else(Vec::new, |flows| flows.under_way())
}

/// They no longer talk to the page that is gone; another one finds them.
pub fn page_gone(app: &AppHandle) {
    if let Some(flows) = app.try_state::<Arc<Flows>>() {
        flows.page_gone();
    }
}

/// The server they were with is gone: another account, the module off, a test run.
pub fn stop_all(app: &AppHandle) {
    if let Some(flows) = app.try_state::<Arc<Flows>>() {
        flows.stop_all();
    }
}
