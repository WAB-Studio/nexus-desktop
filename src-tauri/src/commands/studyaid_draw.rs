//! For the page that draws what studyAid's agents look at (`draw::LABEL`), the only one that may call these.

use tauri::AppHandle;

use crate::adapters::studyaid::StudyAidError;
use crate::modules::studyaid::draw::{self, Drawing, Drawn};

#[tauri::command(async)]
pub fn studyaid_drawing(app: AppHandle) -> Result<Drawing, StudyAidError> {
    draw::drawing(&app)
}

#[tauri::command(async)]
pub fn studyaid_drawn(app: AppHandle, drawn: Drawn) -> Result<(), StudyAidError> {
    draw::drawn(&app, drawn)
}
