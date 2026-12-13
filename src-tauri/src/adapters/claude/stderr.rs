//! What the sidecar (or Claude Code through it) wrote to stderr, reduced to known failure kinds for the log.
//! The raw text is never kept: it can echo the phrase, and `logging::redact` can't tell plain words apart (RNF-11).
//! The one exception is the sidecar's own `nexus-log: ` lines (`sidecar/claude/src/run-log.ts`), which carry only
//! server and tool names, and are logged as they are.

use std::sync::{Arc, Mutex};

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::ChildStderr;

/// A kind and the markers that reveal it, matched case-insensitively.
const KINDS: &[(&str, &[&str])] = &[
    (
        "not logged in",
        &[
            "not logged in",
            "/login",
            "invalid api key",
            "oauth token",
            "authentication",
        ],
    ),
    ("rate limited", &["rate limit", "usage limit", "overloaded"]),
    ("timeout", &["timeout", "timed out", "etimedout"]),
    (
        "network",
        &[
            "econnrefused",
            "econnreset",
            "enotfound",
            "eai_again",
            "fetch failed",
            "socket hang up",
            "network",
        ],
    ),
];

/// `sidecar/claude/src/run-log.ts`'s `LOG_PREFIX`.
const LOG_PREFIX: &str = "nexus-log: ";

/// The kinds seen so far. It is always read: a full pipe would block the process.
#[derive(Clone, Default)]
pub struct Stderr(Arc<Mutex<Seen>>);

#[derive(Default)]
struct Seen {
    lines: usize,
    kinds: Vec<&'static str>,
}

impl Stderr {
    pub(super) fn follow(&self, pipe: ChildStderr) {
        let this = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut pipe = BufReader::new(pipe).lines();
            while let Ok(Some(line)) = pipe.next_line().await {
                this.note(&line);
            }
        });
    }

    pub fn note(&self, line: &str) {
        if let Some(run) = line.trim().strip_prefix(LOG_PREFIX) {
            log::info!("claude: {run}");
            return;
        }
        let line = line.trim().to_lowercase();
        if line.is_empty() {
            return;
        }
        let mut seen = self.0.lock().unwrap();
        seen.lines += 1;
        for (kind, markers) in KINDS {
            if !seen.kinds.contains(kind) && markers.iter().any(|m| line.contains(m)) {
                seen.kinds.push(kind);
            }
        }
    }

    pub fn summary(&self) -> String {
        let seen = self.0.lock().unwrap();
        match (seen.lines, seen.kinds.is_empty()) {
            (0, _) => "none".into(),
            (n, true) => format!("{n} lines, unclassified"),
            (n, false) => format!("{n} lines, {}", seen.kinds.join(", ")),
        }
    }
}

/// The one log line for a failed request: the cause's code, the sidecar's exit status and the stderr kinds.
/// A cause that isn't a snake_case code (an older sidecar's error text) is dropped.
pub fn failure_line(unavailable: bool, cause: &str, exit: &str, stderr: &Stderr) -> String {
    let is_code = !cause.is_empty()
        && cause.len() <= 48
        && cause
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    let cause = if is_code { cause } else { "unclassified" };
    format!(
        "Claude {}: {cause}; sidecar {exit}; stderr: {}",
        if unavailable { "unavailable" } else { "failed" },
        stderr.summary()
    )
}
