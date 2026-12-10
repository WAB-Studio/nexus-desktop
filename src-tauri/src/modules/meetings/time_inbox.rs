//! RF-44: after processing, each meeting's time is filed in TimeLog through the outbox, or waits in the Inbox when
//! the project is a doubt or TimeLog didn't take it. What waits, and what was filed (to place later meetings with
//! the same people), is kept in `<meetings>/timelog.json`; it never leaves the PC.

use std::path::Path;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, UNIX_EPOCH};

use serde_json::json;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use super::processing::Job;
use super::runtime::Root;
use super::time_entry::{self, Entry, Guess};
use crate::adapters::store::SqlCipherStore;
use crate::commands::modules::Registry;
use crate::core::options::list_rows;
use crate::core::outbox::Outbox;
use crate::modules::timelog;
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;
use crate::ports::meeting_store::MeetingStore;

const FILE: &str = "timelog.json";
/// Read, change and write the file as one step.
static FILE_LOCK: Mutex<()> = Mutex::new(());

pub fn load(root: &Path) -> Vec<Entry> {
    std::fs::read(root.join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Puts `entry` in place of the meeting's, through a temporary file so a cut never leaves half of it.
fn keep(root: &Path, entry: Entry) {
    let _lock = FILE_LOCK.lock().unwrap_or_else(PoisonError::into_inner);
    let mut entries = load(root);
    entries.retain(|e| e.meeting != entry.meeting);
    entries.push(entry);
    let temp = root.join(format!("{FILE}.tmp"));
    let written = serde_json::to_vec(&entries)
        .map_err(std::io::Error::other)
        .and_then(|bytes| std::fs::write(&temp, bytes))
        .and_then(|()| std::fs::rename(&temp, root.join(FILE)));
    if let Err(e) = written {
        log::warn!("meeting time not kept: {e}");
    }
}

/// The person's TimeLog projects, by name. TimeLog not answering is no projects: the meeting waits in the Inbox.
pub async fn projects(outbox: &Outbox) -> Vec<String> {
    let Some(timelog) = outbox.connector(timelog::ID) else {
        return Vec::new();
    };
    match timelog.query("list_projects", json!({})).await {
        Ok(answer) => list_rows(&answer)
            .iter()
            .filter_map(|row| row["name"].as_str().or(row.as_str()).map(String::from))
            .collect(),
        Err(e) => {
            log::info!("TimeLog projects not read: {e}");
            Vec::new()
        }
    }
}

/// Sends the meeting's time under `project`; once TimeLog took it, it no longer waits.
pub async fn file(
    root: &Path,
    outbox: &Outbox,
    mut entry: Entry,
    project: String,
) -> Result<(), PortError> {
    outbox
        .confirm(&time_entry::command(&entry, &project))
        .await?;
    entry.project = Some(project);
    keep(root, entry);
    Ok(())
}

/// Every processed meeting of the group not filed yet, while TimeLog is on. Test recordings never are.
pub async fn after_processing(app: &AppHandle, jobs: &[Job]) {
    let enabled = app.try_state::<Registry>().is_some_and(|r| {
        r.read()
            .unwrap_or_else(PoisonError::into_inner)
            .enabled_module(timelog::ID)
            .is_ok()
    });
    let (Some(root), Some(outbox), Some(store)) = (
        app.try_state::<Root>(),
        app.try_state::<Arc<Outbox>>(),
        app.try_state::<Arc<SqlCipherStore>>(),
    ) else {
        return;
    };
    if !enabled {
        return;
    }
    let known = load(&root.0);
    let jobs: Vec<&Job> = jobs
        .iter()
        .filter(|job| !job.manifest.test && !known.iter().any(|e| e.meeting == job.manifest.id))
        .collect();
    if jobs.is_empty() {
        return;
    }
    let projects = projects(&outbox).await;
    for job in jobs {
        let Some(entry) = entry_of(job, store.as_ref(), store.as_ref()) else {
            continue;
        };
        let past = load(&root.0);
        match time_entry::guess(&entry.title, &entry.people, &past, &projects) {
            Guess::Sure(project) => {
                let id = entry.meeting;
                let waiting = Entry {
                    candidates: vec![project.clone()],
                    ..entry.clone()
                };
                if let Err(e) = file(&root.0, &outbox, entry, project).await {
                    log::info!("meeting {id}: its time waits in the Inbox: {e}");
                    keep(&root.0, waiting);
                }
            }
            Guess::Unsure(candidates) => keep(
                &root.0,
                Entry {
                    candidates,
                    ..entry
                },
            ),
        }
    }
}

/// The meeting as TimeLog gets it: Claude's title, else the window's; who spoke, by the names "Who is who" gave.
fn entry_of(job: &Job, store: &dyn MeetingStore, activity: &dyn ActivityStore) -> Option<Entry> {
    let id: Uuid = job.manifest.id;
    let detail = store.detail(id).ok().flatten()?;
    let duration_ms = detail.listed.duration_ms?;
    let from = UNIX_EPOCH + Duration::from_millis(detail.listed.started_at_ms);
    let to = job
        .manifest
        .ended_at_ms
        .map_or(from + Duration::from_millis(duration_ms), |end| {
            UNIX_EPOCH + Duration::from_millis(end)
        });
    let events = activity.between(from, to).unwrap_or_default();
    let mut people: Vec<String> = detail.voices.values().cloned().collect();
    people.sort();
    people.dedup();
    Some(Entry {
        meeting: id,
        title: detail
            .listed
            .title
            .unwrap_or_else(|| job.manifest.title.clone()),
        started_at_ms: detail.listed.started_at_ms,
        duration_ms,
        tracked_seconds: time_entry::tracked(&events, job.manifest.app, from, to).as_secs(),
        people,
        candidates: Vec::new(),
        project: None,
    })
}
