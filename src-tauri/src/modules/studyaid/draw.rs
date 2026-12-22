//! What studyAid's agents look at before the student does: a section of the manual, the courses' logos. A page of Nexus's
//! own draws them off the screen, in the window `LABEL`, and its picture goes to the agent through the local proxy.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

use crate::adapters::studyaid::StudyAidError;

/// Its page is `studyaid-draw.html` (capabilities/studyaid_draw.json).
pub const LABEL: &str = "studyaid-draw";

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// A section, with its fonts, formulas and diagrams.
    Blocks,
    /// As `<img>`: an agent's SVG may not be valid.
    Logos,
}

/// What the page draws.
#[derive(Debug, Clone, Serialize)]
pub struct Drawing {
    pub kind: Kind,
    /// The agent's, as its tool gave it.
    pub input: Value,
}

/// What the page answers once it is all on screen: its size in CSS pixels, or why it could not.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Drawn {
    Size { width: u32, height: u32 },
    Failed(String),
}

/// A PNG, for the proxy's `/draw/…`.
pub async fn picture(_app: &AppHandle, _drawing: Drawing) -> Result<Vec<u8>, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

/// The drawing its page was opened for.
pub fn drawing(_app: &AppHandle) -> Result<Drawing, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}

pub fn drawn(_app: &AppHandle, _drawn: Drawn) -> Result<(), StudyAidError> {
    Err(StudyAidError::NotBuilt)
}
