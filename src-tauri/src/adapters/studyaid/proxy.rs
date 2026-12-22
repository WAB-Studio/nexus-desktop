//! The local address the sidecar's studyAid tasks call: the server's tools (`/mcp`) and SDK sessions
//! (`/api/sdk-sessions/…`), passed on by `Backend::open` byte by byte, and the pictures `modules::studyaid::draw` makes
//! (`/draw/blocks`, `/draw/logos`). Its key is its own, new at each start; Claude never holds the student's token.

use tauri::AppHandle;

use super::StudyAidError;

/// What each task gets as `run.base` and `run.key`.
#[derive(Debug, Clone)]
pub struct Proxy {
    /// `http://127.0.0.1:<port>`.
    pub base: String,
    pub key: String,
}

/// Serves it for as long as Nexus runs.
pub async fn serve(_app: &AppHandle) -> Result<Proxy, StudyAidError> {
    Err(StudyAidError::NotBuilt)
}
