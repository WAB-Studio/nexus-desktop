//! For the page that draws what studyAid's agents look at (`draw::LABEL`), the only one that may call these.

use tauri::AppHandle;

use crate::adapters::studyaid::StudyAidError;
use crate::modules::studyaid::draw::{self, Asked, Drawn};

#[tauri::command(async)]
pub fn studyaid_drawing(app: AppHandle) -> Result<Asked, StudyAidError> {
    draw::drawing(&app)
}

#[tauri::command(async)]
pub fn studyaid_drawn(app: AppHandle, id: u64, drawn: Drawn) {
    draw::drawn(&app, id, drawn);
}
