//! What a recording listens to (RF-28), as Meeting Transcriber's "Record a meeting" card offers it:
//! "the others" as one program's audio or everything the machine plays, and "me" as a microphone or
//! none at all.

use serde::{Deserialize, Serialize};

use crate::ports::app_probe::AppSnapshot;
use crate::ports::audio::AudioSource;

/// Meeting Transcriber's name for the whole machine's loopback (`capture_source_changes.heard`).
pub const WHOLE_MACHINE: &str = "everything this machine plays";

/// A program whose audio can be recorded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Source {
    pub process_id: u32,
    /// The executable without `.exe` (`brave`).
    pub name: String,
    /// What the picker shows: the program's own name for itself (`Google Chrome`), else `name`. Never a window
    /// or tab title.
    pub title: String,
}

/// Every program playing audio now (`playing`: the processes with an active output session) but Nexus, once, by
/// the name `describe` finds for it. A helper process counts as its program (Chrome plays from a child of the
/// browser's own process): the program's first process is followed, and its loopback records the whole tree.
pub fn sources(
    snapshot: &AppSnapshot,
    own_pid: u32,
    playing: &[u32],
    describe: impl Fn(u32) -> Option<String>,
) -> Vec<Source> {
    let find = |pid: u32| snapshot.processes.iter().find(|p| p.pid == pid);
    let mut sources: Vec<Source> = Vec::new();
    for &pid in playing {
        let Some(mut process) = find(pid) else {
            continue;
        };
        let mut ours = process.pid == own_pid;
        // Bounded: a reused process id can make the parents loop.
        for _ in 0..32 {
            let Some(parent) = find(process.parent).filter(|p| p.pid != process.pid) else {
                break;
            };
            ours |= parent.pid == own_pid;
            if !parent.name.eq_ignore_ascii_case(&process.name) {
                break;
            }
            process = parent;
        }
        if ours || sources.iter().any(|s| s.process_id == process.pid) {
            continue;
        }
        let name = process
            .name
            .trim_end_matches(".exe")
            .trim_end_matches(".EXE")
            .to_string();
        let title = describe(process.pid).unwrap_or_else(|| name.clone());
        if sources.iter().any(|s| s.title.eq_ignore_ascii_case(&title)) {
            continue;
        }
        sources.push(Source {
            process_id: process.pid,
            name,
            title,
        });
    }
    sources.sort_by_key(|s| s.title.to_lowercase());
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

/// "Me": channel 1. `id` `None` is the default microphone (Sound settings' "Default device").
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

/// Windows moved a channel to another device mid-recording (MT's "Now recording ‘X’ instead of ‘Y’"): the
/// default output under "all audio", or the default microphone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Moved {
    /// 0 the others, 1 the microphone.
    pub channel: u8,
    pub from: String,
    pub to: String,
    pub at_ms: u64,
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
