use tauri::{AppHandle, State};

use crate::ports::PortError;
use crate::testing::{self, TestMcp, TestMcpError, TestMcpStarted, TestMcpStatus};

/// RF-43: Settings' switch. The key comes only in this answer.
#[tauri::command]
pub async fn test_mcp_start(
    app: AppHandle,
    discard_pending: Option<bool>,
) -> Result<TestMcpStarted, TestMcpError> {
    testing::start(&app, discard_pending.unwrap_or(false)).await
}

#[tauri::command]
pub async fn test_mcp_stop(app: AppHandle) -> Result<(), PortError> {
    testing::stop(&app).await
}

#[tauri::command]
pub fn test_mcp_status(test: State<TestMcp>) -> TestMcpStatus {
    test.status()
}
