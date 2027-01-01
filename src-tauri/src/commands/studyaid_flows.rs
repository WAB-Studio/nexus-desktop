//! studyAid's agents, for its view (RF-34).

use std::sync::Arc;

use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::adapters::studyaid::StudyAidError;
use crate::modules::studyaid::flows::{FlowInfo, FlowMessage, Flows};

#[tauri::command]
pub async fn studyaid_run_flow(
    app: AppHandle,
    flow: String,
    args: Value,
    on_event: Channel<FlowMessage>,
) -> Result<FlowInfo, StudyAidError> {
    let flows = app.state::<Arc<Flows>>().inner().clone();
    flows.run(&flow, args, on_event).await
}

#[tauri::command(async)]
pub fn studyaid_watch_flow(
    flows: State<Arc<Flows>>,
    id: Uuid,
    on_event: Channel<FlowMessage>,
) -> Result<(), StudyAidError> {
    flows.watch(id, on_event)
}

#[tauri::command(async)]
pub fn studyaid_stop_flow(flows: State<Arc<Flows>>, id: Uuid) {
    flows.stop(id);
}

#[tauri::command(async)]
pub fn studyaid_flows(flows: State<Arc<Flows>>) -> Vec<FlowInfo> {
    flows.running()
}

/// Until when the student's Claude plan is at its limit (ms).
#[tauri::command(async)]
pub fn studyaid_usage_limit(flows: State<Arc<Flows>>) -> Option<i64> {
    flows.limit.borrow().map(|at| at.timestamp_millis())
}
