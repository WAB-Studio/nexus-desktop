//! RF-45: studyAid's study sessions become study time in TimeLog. While studyAid runs, Nexus reads its sessions
//! (`GET /api/study-sessions`: course and time only) and keeps them in the store, one per id; TimeLog's daily
//! upload takes them from there, retrying like any day, so a session is never sent twice nor lost offline.

use std::time::{Duration, SystemTime};

use chrono::DateTime;
use reqwest::Client;
use serde::Deserialize;
use tauri::Url;

use crate::modules::timelog::event::StudySession;
use crate::modules::timelog::summary::MAX_DAYS;
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

/// How often sessions are read while studyAid runs.
pub const INTERVAL: Duration = Duration::from_secs(5 * 60);
/// studyAid's API key header (`app/server/src/http/api-token.ts`).
const TOKEN_HEADER: &str = "x-studyaid-token";
const TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Deserialize)]
struct Sessions {
    sessions: Vec<Session>,
}

#[derive(Deserialize)]
struct Session {
    id: String,
    course: String,
    start: String,
    end: String,
    seconds: u64,
}

/// Reads the sessions of TimeLog's upload window from studyAid at `web` and saves them. Returns how many changed.
pub async fn sync(
    http: &Client,
    web: &Url,
    key: &str,
    store: &dyn ActivityStore,
    now: SystemTime,
) -> Result<usize, PortError> {
    let since = DateTime::<chrono::Utc>::from(now - Duration::from_secs(86_400 * MAX_DAYS as u64));
    let mut url = web.join("api/study-sessions").expect("valid path");
    url.query_pairs_mut()
        .append_pair("since", &since.format("%Y-%m-%dT%H:%M:%SZ").to_string());
    let response = http
        .get(url)
        .header(TOKEN_HEADER, key)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| PortError::Unavailable(e.to_string()))?;
    if !response.status().is_success() {
        return Err(PortError::Unavailable(format!(
            "studyAid sessions: {}",
            response.status()
        )));
    }
    let read: Sessions = response
        .json()
        .await
        .map_err(|e| PortError::Failed(e.to_string()))?;
    store.save_study(&sessions_of(read.sessions))
}

/// A session whose times don't read is skipped, not the whole answer.
fn sessions_of(read: Vec<Session>) -> Vec<StudySession> {
    let at = |text: &str| {
        DateTime::parse_from_rfc3339(text)
            .ok()
            .map(SystemTime::from)
    };
    read.into_iter()
        .filter_map(|s| {
            Some(StudySession {
                start: at(&s.start)?,
                end: at(&s.end)?,
                id: s.id,
                course: s.course,
                seconds: s.seconds,
            })
        })
        .collect()
}
