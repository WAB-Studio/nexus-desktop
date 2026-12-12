//! RF-67: the log table. `logging::plugin` sends every `nexus_lib` line at info and above, already redacted, to
//! `record`, which only queues it; one writer thread puts the queue in the store, so a log call never waits on the
//! store or its lock. Lines from before the store opens wait in the queue; past `QUEUE` they are dropped.

use std::sync::mpsc::{self, Receiver, SyncSender};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use crate::adapters::log_store::LogEntry;
use crate::adapters::store::SqlCipherStore;

const QUEUE: usize = 1000;
const MAX_CHARS: usize = 500;
const KEEP_MS: i64 = 30 * 86_400_000;

type Queue = (SyncSender<LogEntry>, Mutex<Option<Receiver<LogEntry>>>);

static QUEUED: LazyLock<Queue> = LazyLock::new(|| {
    let (sender, receiver) = mpsc::sync_channel(QUEUE);
    (sender, Mutex::new(Some(receiver)))
});

/// The log target's end: queues the line and never blocks.
pub fn record(line: &log::Record) {
    let entry = LogEntry {
        at: chrono::Utc::now().timestamp_millis(),
        level: line.level().as_str().to_lowercase(),
        area: area(line.target()),
        message: line.args().to_string().chars().take(MAX_CHARS).collect(),
    };
    let _ = QUEUED.0.try_send(entry);
}

/// Once the store is open: deletes the lines older than 30 days and starts the writer.
pub fn start(store: Arc<SqlCipherStore>) {
    let Some(receiver) = QUEUED
        .1
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
    else {
        return;
    };
    if let Err(e) = store.prune_log(chrono::Utc::now().timestamp_millis() - KEEP_MS) {
        log::warn!("old log lines not deleted: {e}");
    }
    let writer = std::thread::Builder::new()
        .name("log-table".into())
        .spawn(move || {
            // A failed write is dropped: logging it would come back here.
            for entry in receiver {
                let _ = store.add_log(&entry);
            }
        });
    if let Err(e) = writer {
        log::warn!("log table not started: {e}");
    }
}

/// The part of Nexus a line comes from, by its module: `nexus_lib::modules::backup::runtime` → `backup`,
/// `nexus_lib::adapters::google` → `google`, `nexus_lib::bar` → `bar`, `nexus_lib` → `app`.
pub fn area(target: &str) -> String {
    let mut parts = target.split("::").skip(1);
    let first = parts.next();
    let area = match first {
        Some("modules" | "adapters" | "commands" | "core") => parts.next().or(first),
        other => other,
    };
    area.unwrap_or("app").to_string()
}
