//! Home's "Your day" card (RF-44): read-only.

use tauri::AppHandle;

use crate::day_summary::{DaySummary, runtime};

#[tauri::command]
pub async fn day_summary(app: AppHandle) -> DaySummary {
    runtime::read(&app).await
}
