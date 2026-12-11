//! RF-45: studyAid's study sessions become study blocks in TimeLog. While studyAid runs, Nexus reads its sessions
//! (`GET /api/study-sessions`: course and time only) into the store, one per id. Each finished one goes to TimeLog's
//! `log_block` through the outbox under a command id derived from the session's, so a retry, a restart or a second
//! read never logs it twice; while TimeLog is down it waits in the store and is sent on a later try.

use std::time::{Duration, SystemTime};

use chrono::{DateTime, Utc};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::Url;
use uuid::Uuid;

use crate::core::command::Command;
use crate::core::options::list_rows;
use crate::core::outbox::Outbox;
use crate::modules::timelog;
use crate::modules::timelog::event::{Activity, ActivityEvent, StudySession};
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

/// How often sessions are read while studyAid runs, and unsent ones tried again.
pub const INTERVAL: Duration = Duration::from_secs(5 * 60);
pub const ACTION: &str = "log_block";
/// Study blocks' own namespace of command ids, apart from meetings'.
const NAMESPACE: Uuid = Uuid::from_u128(0x6b1f_2c7e_9a4d_4e0b_8f3a_5d2c_1e9b_7a40);
/// studyAid's API key header (`app/server/src/http/api-token.ts`).
pub(super) const TOKEN_HEADER: &str = "x-studyaid-token";
pub(super) const TIMEOUT: Duration = Duration::from_secs(10);
/// How far back sessions are read: a week studied away from Nexus still arrives.
const LOOKBACK: Duration = Duration::from_secs(31 * 86_400);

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
    finished: bool,
}

/// Reads studyAid's recent sessions at `web` and saves them. Returns how many changed.
pub async fn read(
    http: &Client,
    web: &Url,
    key: &str,
    store: &dyn ActivityStore,
    now: SystemTime,
) -> Result<usize, PortError> {
    let mut url = web.join("api/study-sessions").expect("valid path");
    url.query_pairs_mut()
        .append_pair("since", &iso(now - LOOKBACK));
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

/// Sends every finished session TimeLog hasn't taken, oldest first. Stops at the first failure: TimeLog is down or
/// refused it, and the rest wait for the next try. Returns how many were sent.
pub async fn send(outbox: &Outbox, store: &dyn ActivityStore) -> Result<usize, PortError> {
    let unsent = store.unsent_study()?;
    if unsent.is_empty() {
        return Ok(0);
    }
    let projects = projects(outbox).await;
    for session in &unsent {
        let events = store.between(session.start, session.end)?;
        let project = projects
            .iter()
            .find(|(_, name)| name.eq_ignore_ascii_case(session.course.trim()))
            .map(|(id, _)| id.as_str());
        outbox
            .confirm(&command(
                session,
                project,
                tracked(&events, session.start, session.end),
            ))
            .await?;
        store.mark_study_sent(&session.id)?;
    }
    Ok(unsent.len())
}

/// One command per session, whatever else changes: sending it again never logs it twice. Only the course and the
/// time leave the PC.
pub fn command(session: &StudySession, project: Option<&str>, tracked: Duration) -> Command {
    let mut payload = json!({
        "kind": "study",
        "title": session.course,
        "start": iso(session.start),
        "durationSeconds": session.seconds,
        "trackedSeconds": tracked.as_secs().min(session.seconds),
    });
    if let Some(project) = project {
        payload["projectId"] = project.into();
    }
    Command {
        id: Uuid::new_v5(&NAMESPACE, session.id.as_bytes()),
        module: timelog::ID.into(),
        action: ACTION.into(),
        payload,
    }
}

/// What the tracker already counted in studyAid's window during the session: Nexus's window (studyAid is embedded
/// there) or a browser page on this PC (studyAid opened from its own shortcut). TimeLog relabels it as study instead
/// of adding it again.
pub fn tracked(events: &[ActivityEvent], from: SystemTime, to: SystemTime) -> Duration {
    let local = |url: &str| {
        Url::parse(url)
            .ok()
            .and_then(|u| u.host_str().map(|h| h == "127.0.0.1" || h == "localhost"))
            .unwrap_or(false)
    };
    events
        .iter()
        .filter(|e| match &e.activity {
            Activity::Window { app, url, .. } => {
                app.eq_ignore_ascii_case("nexus.exe") || url.as_deref().is_some_and(local)
            }
            Activity::Afk => false,
        })
        .filter_map(|e| e.end.min(to).duration_since(e.start.max(from)).ok())
        .sum()
}

/// The person's TimeLog projects as (id, name). TimeLog not answering is none: the block goes with its title only.
async fn projects(outbox: &Outbox) -> Vec<(String, String)> {
    let Some(timelog) = outbox.connector(timelog::ID) else {
        return Vec::new();
    };
    match timelog.query("list_projects", json!({})).await {
        Ok(answer) => list_rows(&answer).iter().filter_map(project).collect(),
        Err(e) => {
            log::info!("TimeLog projects not read: {e}");
            Vec::new()
        }
    }
}

fn project(row: &Value) -> Option<(String, String)> {
    Some((
        row["id"].as_str()?.to_string(),
        row["name"].as_str()?.trim().to_string(),
    ))
}

fn iso(at: SystemTime) -> String {
    DateTime::<Utc>::from(at)
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string()
}

/// A session whose times don't read is skipped, not the whole answer.
fn sessions_of(read: Vec<Session>) -> Vec<StudySession> {
    let at = |text: &str| {
        DateTime::parse_from_rfc3339(text)
            .ok()
            .map(SystemTime::from)
    };
    read.into_iter()
        .filter(|s| s.seconds >= 1)
        .filter_map(|s| {
            Some(StudySession {
                start: at(&s.start)?,
                end: at(&s.end)?,
                id: s.id,
                course: s.course,
                seconds: s.seconds,
                finished: s.finished,
            })
        })
        .collect()
}
