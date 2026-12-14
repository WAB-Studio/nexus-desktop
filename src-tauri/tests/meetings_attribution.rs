//! RF-29 across a group: a Meet and a Teams meeting record at the same time, so the user's line is on both
//! microphones. Claude's verdicts are reconciled, so the line is never lost everywhere nor kept twice; and a
//! group regrouped after a restart still contests the lines with its member already summarised.

use std::path::{Path, PathBuf};
use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::outbox::Outbox;
use nexus_lib::modules;
use nexus_lib::modules::meetings::detect::MeetingApp;
use nexus_lib::modules::meetings::manifest::{self, Manifest};
use nexus_lib::modules::meetings::model::ME;
use nexus_lib::modules::meetings::processing::{Job, Ports, process};
use nexus_lib::modules::meetings::recorder::Channel;
use nexus_lib::modules::meetings::transcript;
use nexus_lib::ports::PortError;
use nexus_lib::ports::extractor::Extractor;
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::ports::transcription::{Transcriber, Utterance};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

mod common;

const LINE: &str = "I'll send the deck tomorrow.";
const STARTED: u64 = 1_700_000_000_000;

/// Every channel is already transcribed beside its recording: Deepgram is never asked.
struct NoDeepgram;

#[async_trait]
impl Transcriber for NoDeepgram {
    async fn transcribe(
        &self,
        _: &Path,
        _: bool,
        _: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        panic!("Deepgram asked again");
    }
}

/// Answers where the user's lines were said, the same for every line of a meeting, and any summary.
struct FakeClaude(fn(&str) -> &'static str);

#[async_trait]
impl Extractor for FakeClaude {
    async fn extract(&self, _: &str, text: &str, schema: &Value) -> Result<Value, PortError> {
        if schema["properties"].get("lines").is_none() {
            return Ok(json!({
                "abstract": "A sync.",
                "title": "Sync",
                "summary": "A sync.",
                "decisions": [],
                "actions": [],
                "open_questions": [],
                "labels": []
            }));
        }
        let mic = &text[text.find("The user's microphone:").unwrap()..];
        let place = (self.0)(text);
        let lines: Vec<Value> = mic
            .lines()
            .filter_map(|l| {
                l.strip_prefix('#')?
                    .split(' ')
                    .next()?
                    .parse::<usize>()
                    .ok()
            })
            .map(|n| json!({ "n": n, "place": place }))
            .collect();
        Ok(json!({ "lines": lines }))
    }
}

fn is_meet(text: &str) -> bool {
    text.starts_with("This meeting (meet ")
}

/// A one-minute recording: someone on the app, the user's line on the mic, its audio at `loudness`.
fn recording(root: &Path, app: MeetingApp, loudness: i16) -> Job {
    let id = Uuid::new_v4();
    let dir = root.join(id.to_string());
    std::fs::create_dir_all(&dir).unwrap();
    let manifest = Manifest {
        id,
        app,
        title: format!("{app:?} sync"),
        process_id: 0,
        started_at_ms: STARTED,
        ended_at_ms: Some(STARTED + 60_000),
        server: None,
        language: Some("en".into()),
        paused_ms: 0,
        pauses: Vec::new(),
        test: false,
    };
    manifest::write(&dir, &manifest).unwrap();
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut mic = hound::WavWriter::create(dir.join("mic-0000.wav"), spec).unwrap();
    for _ in 0..6_000 {
        mic.write_sample(loudness).unwrap();
    }
    mic.finalize().unwrap();
    let heard = |start_ms: u64, speaker: Option<u32>, text: &str| Utterance {
        start_ms,
        end_ms: start_ms + 2_000,
        speaker,
        text: text.into(),
    };
    let theirs = format!("Can you share the deck, {app:?}?");
    transcript::keep(&dir, Channel::App, &[heard(1_000, Some(0), &theirs)]).unwrap();
    transcript::keep(&dir, Channel::Mic, &[heard(10_000, None, LINE)]).unwrap();
    Job { dir, manifest }
}

struct World {
    root: PathBuf,
    store: std::sync::Arc<nexus_lib::adapters::store::SqlCipherStore>,
    outbox: Outbox,
    registry: RwLock<nexus_lib::core::registry::ModuleRegistry>,
}

impl World {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!("nexus-attribution-{}", Uuid::new_v4()));
        std::fs::create_dir_all(root.join("meetings")).unwrap();
        let store = common::temp_store();
        Self {
            outbox: Outbox::new(store.clone()),
            registry: RwLock::new(modules::registry(&root.join("config"))),
            store,
            root,
        }
    }

    fn process(&self, jobs: &[Job], claude: &FakeClaude, summarise: bool) -> Result<(), PortError> {
        let ports = Ports {
            transcriber: &NoDeepgram,
            extractor: claude,
            registry: &self.registry,
            outbox: &self.outbox,
            store: self.store.as_ref(),
            library: self.store.as_ref(),
            summarise,
            chosen: Vec::new(),
            suggest_labels: false,
            nodex: true,
        };
        block_on(process(jobs, &ports))
    }

    /// The user's line in the meeting, and whether it is doubtful.
    fn line(&self, job: &Job) -> Option<bool> {
        let turns = self.store.turns(job.manifest.id).unwrap();
        assert!(!turns.is_empty(), "the meeting is transcribed");
        let mine: Vec<_> = turns.iter().filter(|t| t.speaker_label == ME).collect();
        assert!(mine.len() <= 1);
        mine.first().map(|t| t.confidence == Some(0.0))
    }
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

#[test]
fn a_line_judged_elsewhere_in_every_meeting_stays_doubtful_where_it_was_heard_best() {
    let world = World::new();
    let meetings = world.root.join("meetings");
    let meet = recording(&meetings, MeetingApp::Meet, 300);
    let teams = recording(&meetings, MeetingApp::Teams, 9_000);
    world
        .process(
            &[meet.clone(), teams.clone()],
            &FakeClaude(|_| "elsewhere"),
            false,
        )
        .unwrap();
    assert_eq!(world.line(&meet), None);
    assert_eq!(
        world.line(&teams),
        Some(true),
        "kept, doubtful, in the louder one"
    );
}

#[test]
fn a_line_judged_here_in_two_meetings_stays_only_where_it_was_heard_best() {
    let world = World::new();
    let meetings = world.root.join("meetings");
    let meet = recording(&meetings, MeetingApp::Meet, 9_000);
    let teams = recording(&meetings, MeetingApp::Teams, 300);
    world
        .process(
            &[meet.clone(), teams.clone()],
            &FakeClaude(|_| "here"),
            false,
        )
        .unwrap();
    assert_eq!(world.line(&meet), Some(false));
    assert_eq!(world.line(&teams), None, "not duplicated");
}

#[test]
fn after_a_restart_the_summarised_member_still_contests_the_line() {
    let world = World::new();
    let meetings = world.root.join("meetings");
    let meet = recording(&meetings, MeetingApp::Meet, 300);
    let teams = recording(&meetings, MeetingApp::Teams, 9_000);
    let claude = FakeClaude(|text| if is_meet(text) { "here" } else { "elsewhere" });
    // The Meet meeting was summarised and kept the line; Nodex was down, then Nexus restarted. The Teams
    // meeting comes back alone, as only it is still pending.
    let _ = world.process(std::slice::from_ref(&meet), &claude, true);
    assert!(world.store.is_summarised(meet.manifest.id).unwrap());
    assert_eq!(world.line(&meet), Some(false));
    let _ = world.process(std::slice::from_ref(&teams), &claude, true);
    assert_eq!(world.line(&teams), None, "said in the Meet meeting");
}
