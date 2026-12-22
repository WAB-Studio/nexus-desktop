//! studyAid's agents, for its view (RF-34).

use serde_json::Value;
use tauri::AppHandle;
use tauri::ipc::Channel;
use uuid::Uuid;

use crate::adapters::studyaid::StudyAidError;
use crate::modules::studyaid::flows::{self, FlowInfo, FlowMessage};

#[tauri::command]
pub async fn studyaid_run_flow(
    app: AppHandle,
    flow: String,
    args: Value,
    on_event: Channel<FlowMessage>,
) -> Result<FlowInfo, StudyAidError> {
    flows::run(&app, flow, args, on_event).await
}

#[tauri::command(async)]
pub fn studyaid_watch_flow(
    app: AppHandle,
    id: Uuid,
    on_event: Channel<FlowMessage>,
) -> Result<(), StudyAidError> {
    flows::watch(&app, id, on_event)
}

#[tauri::command]
pub async fn studyaid_stop_flow(app: AppHandle, id: Uuid) -> Result<(), StudyAidError> {
    flows::stop(&app, id).await
}

#[tauri::command(async)]
pub fn studyaid_flows(app: AppHandle) -> Vec<FlowInfo> {
    flows::running(&app)
}
