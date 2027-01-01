//! For the page that draws what studyAid's agents look at (`draw::LABEL`), the only one that may call these.

use std::sync::Arc;

use serde_json::Value;
use tauri::{AppHandle, State};

use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError};
use crate::modules::studyaid::draw::{self, Asked, Drawn};

#[tauri::command(async)]
pub fn studyaid_drawing(app: AppHandle) -> Result<Asked, StudyAidError> {
    draw::drawing(&app)
}

/// A sound that a section shows, as the server has it. The page asks for nothing else of the server's.
#[tauri::command]
pub async fn studyaid_sound(
    backend: State<'_, Arc<Backend>>,
    id: String,
) -> Result<Value, StudyAidError> {
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(StudyAidError::Failed);
    }
    let request = ApiRequest::get(format!("/api/sounds/{id}"));
    backend.send(&request).await?.accepted()?.json()
}

#[tauri::command(async)]
pub fn studyaid_drawn(app: AppHandle, id: u64, drawn: Drawn) {
    draw::drawn(&app, id, drawn);
}
