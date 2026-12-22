//! What needs the student's Claude (`app/shared/flow.ts`): the server decides each step, the sidecar runs its tasks and
//! this loop carries them. A flow outlives the page that started it.

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::adapters::studyaid::StudyAidError;

/// To every window, all the flows that run (`running`), when one starts or ends.
pub const CHANGED: &str = "studyaid-flows-changed";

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

#[derive(Default)]
pub struct Flows {
    running: Mutex<BTreeMap<Uuid, FlowInfo>>,
}

/// Answers once the server took it; a refusal is its error.
pub async fn run(
    _app: &AppHandle,
    _flow: String,
    _args: Value,
    _page: Channel<FlowMessage>,
) -> Result<FlowInfo, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// All it said so far, then what it says; an error once it no longer runs.
pub fn watch(
    _app: &AppHandle,
    _id: Uuid,
    _page: Channel<FlowMessage>,
) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// The student's Stop.
pub async fn stop(_app: &AppHandle, _id: Uuid) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// Oldest first.
pub fn running(app: &AppHandle) -> Vec<FlowInfo> {
    let Some(flows) = app.try_state::<Flows>() else {
        return Vec::new();
    };
    let mut running: Vec<_> = flows.running.lock().unwrap().values().cloned().collect();
    running.sort_by_key(|flow| flow.started_ms);
    running
}

/// Whether an update must wait (DECISIONS 13).
pub fn busy(app: &AppHandle) -> bool {
    !running(app).is_empty()
}

/// The server they were with is gone: another account, the module off, a test run.
pub fn stop_all(app: &AppHandle) {
    if let Some(flows) = app.try_state::<Flows>() {
        flows.running.lock().unwrap().clear();
    }
}
