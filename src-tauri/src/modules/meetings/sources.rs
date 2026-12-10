//! What a recording listens to (RF-28), as Meeting Transcriber's "Record a meeting" card offers it:
//! "the others" as one program's audio or everything the machine plays, and "me" as a microphone or
//! none at all.

use serde::{Deserialize, Serialize};

use crate::ports::app_probe::AppSnapshot;
use crate::ports::audio::AudioSource;

/// Meeting Transcriber's name for the whole machine's loopback (`capture_source_changes.heard`).
pub const WHOLE_MACHINE: &str = "everything this machine plays";

/// A window whose app's audio can be recorded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Source {
    pub process_id: u32,
    /// The executable without `.exe` (`brave`).
    pub name: String,
    pub title: String,
}

/// Every titled window but Nexus's own, by app name.
pub fn sources(snapshot: &AppSnapshot, own_pid: u32) -> Vec<Source> {
    let mut sources: Vec<Source> = snapshot
        .windows
        .iter()
        .filter(|w| w.pid != own_pid && !w.title.trim().is_empty())
        .filter_map(|w| {
            let process = snapshot.processes.iter().find(|p| p.pid == w.pid)?;
            let name = process
                .name
                .trim_end_matches(".exe")
                .trim_end_matches(".EXE");
            Some(Source {
                process_id: w.pid,
                name: name.to_string(),
                title: w.title.clone(),
            })
        })
        .collect();
    sources.sort_by_key(|s| (s.name.to_lowercase(), s.title.to_lowercase()));
    sources.dedup();
    sources
}

/// "The others": channel 0.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Others {
    /// Everything the machine plays (MT's "All audio").
    All,
    /// One program's audio, its whole process tree.
    Program(Source),
}

impl Others {
    pub fn source(&self) -> AudioSource {
        match self {
            Self::All => AudioSource::System,
            Self::Program(s) => AudioSource::Process(s.process_id),
        }
    }

    /// As `capture_source_changes` names it.
    pub fn name(&self) -> String {
        match self {
            Self::All => WHOLE_MACHINE.into(),
            Self::Program(s) => s.name.clone(),
        }
    }

    /// MT's capture mode (`capture_source_changes.mode`).
    pub fn mode(&self) -> &'static str {
        match self {
            Self::All => "whole_machine",
            Self::Program(_) => "one_program",
        }
    }

    /// The followed program's process; 0 for the whole machine.
    pub fn process_id(&self) -> u32 {
        match self {
            Self::All => 0,
            Self::Program(s) => s.process_id,
        }
    }
}

/// "Me": channel 1. `id` `None` is the default communications microphone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mic {
    pub id: Option<String>,
    pub name: String,
}

impl Mic {
    pub fn source(&self) -> AudioSource {
        AudioSource::Microphone(self.id.clone())
    }
}

/// A channel moved to another source mid-recording, as `capture_source_changes` keeps it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceChange {
    pub at_ms: u64,
    /// 0 the others, 1 the microphone.
    pub channel: u8,
    pub heard: String,
    pub was_hearing: String,
    /// The microphone's device; never for channel 0.
    pub device_id: Option<String>,
    /// Channel 0's capture mode; never for channel 1.
    pub mode: Option<&'static str>,
}

impl SourceChange {
    pub fn others(at_ms: u64, was: &Others, now: &Others) -> Self {
        Self {
            at_ms,
            channel: 0,
            heard: now.name(),
            was_hearing: was.name(),
            device_id: None,
            mode: Some(now.mode()),
        }
    }

    /// No microphone reads as an empty name.
    pub fn mic(at_ms: u64, was: Option<&Mic>, now: Option<&Mic>) -> Self {
        let name = |mic: Option<&Mic>| mic.map(|m| m.name.clone()).unwrap_or_default();
        Self {
            at_ms,
            channel: 1,
            heard: name(now),
            was_hearing: name(was),
            device_id: now.and_then(|m| m.id.clone()),
            mode: None,
        }
    }
}
