//! Meetings after the call (RF-30 to RF-33): a recorded Discord call → `Processing` → its server
//! confirmed → final transcription (fake Deepgram) as numbered turns in the meetings store → a cited
//! extraction (fake Claude) → a Nodex note command that passed Nodex's checks; Nodex down → the group
//! waits and its retry sends the note once, transcribing and summarizing nothing again → `Ready`.

use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::thread;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::{CommandStatus, Outbox};
use nexus_lib::modules;
use nexus_lib::modules::meetings::corrections::{Correction, MatchMode, Scope};
use nexus_lib::modules::meetings::detect::detect;
use nexus_lib::modules::meetings::manifest;
use nexus_lib::modules::meetings::processing::{Ports, process};
use nexus_lib::modules::meetings::renote::{self, NotePorts, Renoted};
use nexus_lib::modules::meetings::service::{Answer, Meetings, Prompt};
use nexus_lib::modules::meetings::state::MeetingState;
use nexus_lib::modules::meetings::sync::{self, Removed};
use nexus_lib::ports::app_probe::{AppSnapshot, ProcessInfo, WindowInfo};
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use nexus_lib::ports::extractor::Extractor;
use nexus_lib::ports::meeting_library::MeetingLibrary;
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::ports::transcription::{Transcriber, Utterance};
use nexus_lib::ports::{ModuleConnector, PortError, Store};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

use common::FakeSecrets;
mod common;

/// A few blocks per channel, then silence until the recording stops.
struct FakeCapture(Arc<AtomicUsize>);

struct FakeStream {
    left: usize,
    done: Arc<AtomicUsize>,
}

impl AudioCapture for FakeCapture {
    fn open(&self, _source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        Ok(Box::new(FakeStream {
            left: 3,
            done: self.0.clone(),
        }))
    }
}

impl AudioStream for FakeStream {
    fn sample_rate(&self) -> u32 {
        100
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        if self.left > 0 {
            self.left -= 1;
            if self.left == 0 {
                self.done.fetch_add(1, Ordering::SeqCst);
            }
            return Ok(vec![7; 100]);
        }
        thread::sleep(Duration::from_millis(10));
        Ok(Vec::new())
    }
}

/// The other side diarized on the app channel, the user on the mic. Keeps which channel each request sent.
#[derive(Default)]
struct FakeDeepgram(Mutex<Vec<bool>>);

#[async_trait]
impl Transcriber for FakeDeepgram {
    async fn transcribe(
        &self,
        audio: &Path,
        diarize: bool,
        _language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        // FLAC's STREAMINFO: after the rate, channels and bits, the last 36 bits of these 8 bytes are the samples.
        let flac = std::fs::read(audio).unwrap();
        let samples = u64::from_be_bytes(flac[18..26].try_into().unwrap()) & ((1 << 36) - 1);
        assert!(flac.starts_with(b"fLaC") && samples == 300);
        self.0.lock().unwrap().push(diarize);
        let (start_ms, speaker, text) = if diarize {
            (1_000, Some(0), "We launch the campaign on Friday.")
        } else {
            (3_000, None, "I'll send the first email on Thursday.")
        };
        Ok(vec![Utterance {
            start_ms,
            end_ms: start_ms + 2_000,
            speaker,
            text: text.into(),
        }])
    }
}

/// Answers the summary and keeps the transcript it was given.
#[derive(Default)]
struct FakeClaude(Mutex<Vec<String>>);

#[async_trait]
impl Extractor for FakeClaude {
    async fn extract(&self, _: &str, text: &str, _: &Value) -> Result<Value, PortError> {
        self.0.lock().unwrap().push(text.into());
        let evidence = |ordinal: u32, start_ms: u64, speaker: &str, quote: &str| {
            json!({
                "utterance_ordinal": ordinal,
                "start_ms": start_ms,
                "end_ms": start_ms + 2_000,
                "speaker_label": speaker,
                "quoted_text": quote
            })
        };
        Ok(json!({
            "abstract": "The autumn campaign's launch.",
            "title": "Campaign launch",
            "summary": "The launch of the autumn campaign was reviewed.",
            "decisions": [{
                "statement": "Launch on Friday",
                "evidence": evidence(0, 1_000, "ch0:speaker_0", "launch the campaign on Friday")
            }],
            "actions": [{
                "statement": "Send the first email",
                "due_date": "",
                "evidence": evidence(1, 3_000, "ch1:speaker_0", "send the first email")
            }],
            // Cites a turn the meeting doesn't have: dropped.
            "open_questions": [{ "question": "Which list?", "evidence": evidence(9, 0, "ch0:speaker_0", "") }],
            "labels": ["Acme/Campaign"]
        }))
    }
}

/// The id the fake Nodex gives the note.
const NOTE_ID: &str = "0f6a2c1e-3b7d-4e59-9a61-2d8c5f4b7e10";

/// Nodex once it is back: keeps what it wrote. With a refusal set, it refuses every write with it (shelf RC-105).
#[derive(Default)]
struct FakeNodex(Mutex<Vec<Command>>, Mutex<Option<&'static str>>);

#[async_trait]
impl ModuleConnector for FakeNodex {
    fn module(&self) -> &'static str {
        "nodex"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        if let Some(refusal) = *self.1.lock().unwrap() {
            return Err(PortError::Failed(refusal.into()));
        }
        self.0.lock().unwrap().push(command.clone());
        Ok(json!({ "id": NOTE_ID }))
    }
}

fn discord_call() -> AppSnapshot {
    AppSnapshot {
        processes: vec![
            ProcessInfo {
                pid: 300,
                parent: 1,
                name: "Discord.exe".into(),
            },
            ProcessInfo {
                pid: 301,
                parent: 300,
                name: "Discord.exe".into(),
            },
        ],
        windows: vec![WindowInfo {
            pid: 300,
            title: "#general | Acme Team - Discord".into(),
        }],
        mic_users: vec![301],
    }
}

#[test]
fn a_recorded_meeting_ends_as_a_nodex_note() {
    let root = std::env::temp_dir().join(format!("nexus-processing-{}", Uuid::new_v4()));
    let meetings_root = root.join("meetings");
    let done = Arc::new(AtomicUsize::new(0));
    let secrets = FakeSecrets::default();
    std::fs::create_dir_all(&root).unwrap();
    let store = Arc::new(SqlCipherStore::open(&root.join("nexus.db"), &secrets).unwrap());
    let mut meetings = Meetings::new(
        meetings_root.clone(),
        Arc::new(FakeCapture(done.clone())),
        store.clone(),
    );

    meetings.observe(&detect(&discord_call()));
    let [Prompt::Record { id, .. }] = meetings.prompts()[..] else {
        panic!("one call to ask about");
    };
    meetings.answer(id, Answer::Record).unwrap();
    let started = Instant::now();
    while done.load(Ordering::SeqCst) < 2 {
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "chunks never written"
        );
        thread::sleep(Duration::from_millis(10));
    }
    // R3-01: a pause and its resume, once every sample is written, make neither a second job nor a second upload.
    thread::sleep(Duration::from_millis(100));
    meetings.pause(id, true).unwrap();
    meetings.pause(id, false).unwrap();

    // A minute-long call: under 5 s a recording is discarded as a Start then Stop (R2-05).
    let dir = meetings_root.join(id.to_string());
    let mut recorded = manifest::read(&dir).unwrap();
    recorded.started_at_ms -= 60_000;
    manifest::write(&dir, &recorded).unwrap();

    // The call ends; the server was guessed from the title when it started (RF-31).
    for _ in 0..5 {
        meetings.observe(&[]);
    }
    assert!(matches!(
        meetings.sessions()[0].state,
        MeetingState::Processing { .. }
    ));
    assert!(meetings.prompts().is_empty());
    let [group] = &meetings.take_jobs()[..] else {
        panic!("one meeting to process");
    };
    assert!(meetings.take_jobs().is_empty(), "handed out once");
    for _ in 0..3 {
        meetings.observe(&[]);
        assert!(meetings.take_jobs().is_empty(), "handed out once");
    }

    let outbox = Outbox::new(store.clone());
    let registry = RwLock::new(modules::registry(&root.join("config")));
    let (deepgram, claude) = (FakeDeepgram::default(), FakeClaude::default());
    let ports = Ports {
        transcriber: &deepgram,
        extractor: &claude,
        registry: &registry,
        outbox: &outbox,
        store: store.as_ref(),
        library: store.as_ref(),
        summarise: true,
        chosen: Vec::new(),
        suggest_labels: true,
        nodex: true,
    };
    // Nodex is down (no connector yet): the whole group waits for a retry.
    let down = block_on(process(group, &ports));
    assert!(matches!(down, Err(PortError::Unavailable(_))), "{down:?}");

    // Claude read the final transcript, both channels in time order, as numbered turns.
    let read_before = claude.0.lock().unwrap().len();
    let read = claude.0.lock().unwrap().join("\n");
    assert!(read.contains(
        "#0 [00:00:01] ch0:speaker_0 (1000-3000): We launch the campaign on Friday.\n\
         #1 [00:00:03] ch1:speaker_0 (3000-5000): I'll send the first email on Thursday."
    ));
    // The turns and the cited items are in the store, in Meeting Transcriber's shape.
    let turns = store.turns(id).unwrap();
    assert_eq!(turns.len(), 2);
    assert_eq!(
        (turns[1].channel, turns[1].speaker_label.as_str()),
        (Some(1), "ch1:speaker_0")
    );
    let meeting = store.detail(id).unwrap().unwrap();
    assert_eq!(meeting.listed.title.as_deref(), Some("Campaign launch"));
    assert_eq!(meeting.listed.labels, ["Acme/Campaign"]);
    assert_eq!(meeting.decisions[0].evidence.utterance_ordinal, 0);
    assert_eq!(meeting.actions[0].evidence.start_ms, 3_000);
    assert_eq!(meeting.actions[0].due_date, None);
    assert!(
        meeting.open_questions.is_empty(),
        "a citation of no turn is dropped"
    );

    // The note failed in the history, with the meeting's id; nothing retries it but the meeting's job.
    let history = block_on(store.history()).unwrap();
    let [entry] = &history[..] else {
        panic!("one note in the history");
    };
    assert_eq!(entry.status, CommandStatus::Failed);
    let note = &entry.command;
    assert_eq!(
        (note.id, note.module.as_str(), note.action.as_str()),
        (id, "nodex", "note")
    );
    assert!(
        note.payload["title"]
            .as_str()
            .unwrap()
            .ends_with(" Campaign launch")
    );
    assert_eq!(note.payload["folder"], "acme/campaign");
    let body = note.payload["body"].as_str().unwrap();
    // The headings follow the person's language (the meeting's is mixed): only what doesn't change is checked.
    for expected in [
        ": Acme Team\n",
        ": #acme/campaign #discord/acme-team\n",
        "The launch of the autumn campaign was reviewed.",
        "\n\n- Launch on Friday\n",
        "\n\n- Send the first email",
    ] {
        assert!(
            body.contains(expected),
            "{expected:?} missing from:\n{body}"
        );
    }
    assert!(
        !body.contains("We launch the campaign"),
        "no transcript in Nodex"
    );

    // Nodex is back: the retry sends the same note once. RNF-18: each channel was transcribed
    // once and Claude summarized once; processing again pays nothing more.
    let nodex = Arc::new(FakeNodex::default());
    outbox.connect(nodex.clone());
    // "Sync to Nodex" off: the meeting is done on the PC; no note is written and none waits to be.
    block_on(process(
        group,
        &Ports {
            nodex: false,
            chosen: Vec::new(),
            ..ports
        },
    ))
    .unwrap();
    assert!(nodex.0.lock().unwrap().is_empty());
    assert!(store.notes_waiting().unwrap().is_empty());
    block_on(process(group, &ports)).unwrap();
    block_on(process(group, &ports)).unwrap();
    // One upload per channel, the app's (diarized) and the microphone's: never one twice.
    assert_eq!(*deepgram.0.lock().unwrap(), [true, false]);
    assert_eq!(claude.0.lock().unwrap().len(), read_before);
    let sent = nodex.0.lock().unwrap().clone();
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].id, id);
    assert_eq!(
        block_on(store.history()).unwrap()[0].status,
        CommandStatus::Sent
    );

    // RF-32: "send again" once the summary is corrected edits Nodex's note once; unchanged, it sends nothing.
    let spring = Correction {
        id: Uuid::new_v4(),
        wrong: "autumn".into(),
        right: "spring".into(),
        match_mode: MatchMode::Exact,
        scope: Scope::Everywhere,
    };
    store.save_correction(&spring).unwrap();
    let send_again = || {
        let all = store.corrections().unwrap();
        let history = block_on(store.history()).unwrap();
        block_on(sync::resend(id, &meetings_root, &ports, &all, &history)).unwrap();
    };
    send_again();
    send_again();
    let sent = nodex.0.lock().unwrap().clone();
    let [_, edit] = &sent[..] else {
        panic!("one edit after the note: {sent:?}");
    };
    assert_eq!(edit.action, "edit");
    let text = |field: &str| edit.payload[field].as_str().unwrap().to_owned();
    assert!(text("passage").contains("autumn campaign"));
    assert!(text("replacement").contains("spring campaign"));

    // RF-65: the note is moved to the trash on Nodex's website. The next edit, by the note's id, gets Nodex's refusal:
    // the meeting marks its note trashed, writes nothing and leaves nothing waiting; after that no sync, resend or
    // processing touches it again.
    *nodex.1.lock().unwrap() = Some(
        r#"{"error":"La nota está en la papelera.","code":"trashed","id":"0f6a2c1e-3b7d-4e59-9a61-2d8c5f4b7e10","title":"t","trashedAt":"2026-12-11T14:02:00.000Z"}"#,
    );
    store
        .save_correction(&Correction {
            id: Uuid::new_v4(),
            wrong: "reviewed".into(),
            right: "checked".into(),
            match_mode: MatchMode::Exact,
            scope: Scope::Everywhere,
        })
        .unwrap();
    let follow = || {
        let history = block_on(store.history()).unwrap();
        let note_ports = NotePorts {
            store: store.as_ref(),
            library: store.as_ref(),
            registry: &registry,
            outbox: &outbox,
            sent: &history,
        };
        block_on(renote::replace(&meetings_root, id, &note_ports)).unwrap()
    };
    assert_eq!(follow(), Renoted::Removed);
    assert_eq!(
        store.note_removed(id).unwrap().map(|(removed, _)| removed),
        Some(Removed::Trashed)
    );
    assert!(store.notes_waiting().unwrap().is_empty());
    // Nodex would take it now: still nothing is written by itself.
    *nodex.1.lock().unwrap() = None;
    assert_eq!(follow(), Renoted::Removed);
    let all = store.corrections().unwrap();
    let history = block_on(store.history()).unwrap();
    assert!(block_on(sync::resend(id, &meetings_root, &ports, &all, &history)).is_err());
    block_on(process(group, &ports)).unwrap();
    assert_eq!(
        nodex.0.lock().unwrap().len(),
        2,
        "nothing written after the trash"
    );

    meetings.processed(id).unwrap();
    assert!(matches!(
        meetings.sessions()[0].state,
        MeetingState::Ready { .. }
    ));

    drop((meetings, outbox, store)); // closes the database before its folder goes
    std::fs::remove_dir_all(root).unwrap();
}
