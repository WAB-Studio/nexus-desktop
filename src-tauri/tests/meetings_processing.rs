//! Meetings after the call (RF-30 to RF-33): a recorded Discord call → `Processing` → its server
//! confirmed → final transcription (fake Deepgram) as numbered turns in the meetings store → a cited
//! extraction (fake Claude) → a Nodex note command that passed Nodex's checks; Nodex down → the group
//! waits and its retry sends the note once, transcribing and summarizing nothing again → `Ready`. The user's own
//! action items wait in the Inbox once each (RF-45).

use std::collections::HashMap;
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
use nexus_lib::modules::meetings::detect::detect;
use nexus_lib::modules::meetings::manifest;
use nexus_lib::modules::meetings::processing::{Ports, process};
use nexus_lib::modules::meetings::service::{Answer, Meetings, Prompt};
use nexus_lib::modules::meetings::state::MeetingState;
use nexus_lib::modules::meetings::{again, follow_ups};
use nexus_lib::ports::app_probe::{AppSnapshot, ProcessInfo, WindowInfo};
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use nexus_lib::ports::extractor::Extractor;
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::ports::transcription::{Transcriber, Utterance};
use nexus_lib::ports::{ModuleConnector, PortError, SecretStore, Store};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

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
        wav: &Path,
        diarize: bool,
        _language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        assert!(hound::WavReader::open(wav).unwrap().duration() == 300);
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
            // RF-45: the user's own items become Inbox cards; someone else's stays in the summary.
            "actions": [{
                "statement": "Send the first email",
                "due_date": "",
                "evidence": evidence(1, 3_000, "ch1:speaker_0", "send the first email"),
                "mine": true, "kind": "note", "amount_cents": 0
            }, {
                "statement": "Ana reviews the copy",
                "due_date": "",
                "evidence": evidence(0, 1_000, "ch0:speaker_0", "launch the campaign"),
                "mine": false, "kind": "note", "amount_cents": 0
            }, {
                "statement": "Pay the printer",
                "due_date": "2026-12-11",
                "evidence": evidence(1, 3_000, "ch1:speaker_0", "Thursday"),
                "mine": true, "kind": "payment", "amount_cents": 5_000_000
            }],
            // Cites a turn the meeting doesn't have: dropped.
            "open_questions": [{ "question": "Which list?", "evidence": evidence(9, 0, "ch0:speaker_0", "") }],
            "labels": ["Acme/Campaign"]
        }))
    }
}

/// Nodex once it is back: keeps what it received.
#[derive(Default)]
struct FakeNodex(Mutex<Vec<Command>>);

#[async_trait]
impl ModuleConnector for FakeNodex {
    fn module(&self) -> &'static str {
        "nodex"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        self.0.lock().unwrap().push(command.clone());
        Ok(Value::Null)
    }
}

#[derive(Default)]
struct FakeSecrets(Mutex<HashMap<String, String>>);

impl SecretStore for FakeSecrets {
    fn get(&self, key: &str) -> Result<Option<String>, PortError> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().remove(key);
        Ok(())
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

    // The call ends: processing waits for the server guessed from the title (RF-31).
    for _ in 0..5 {
        meetings.observe(&[]);
    }
    assert!(matches!(
        meetings.sessions()[0].state,
        MeetingState::Processing { .. }
    ));
    let [Prompt::Server { guess, .. }] = &meetings.prompts()[..] else {
        panic!("the server is asked");
    };
    assert_eq!(guess, "Acme Team");
    assert!(meetings.take_jobs().is_empty());
    meetings.answer_server(id, "Acme").unwrap();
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
        suggest_labels: true,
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
        ": Acme\n",
        ": #acme/campaign #discord/acme\n",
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

    meetings.processed(id).unwrap();
    assert!(matches!(
        meetings.sessions()[0].state,
        MeetingState::Ready { .. }
    ));

    // RF-45: one card per item of the user's, never again: not on the retries above, not after a restart and a
    // "Summarise again".
    let reopened = SqlCipherStore::open(&root.join("nexus.db"), &secrets).unwrap();
    block_on(again::summarise(id, &reopened, &claude, true)).unwrap();
    let cards = store.pending_follow_ups().unwrap();
    let statements: Vec<_> = cards.iter().map(|c| c.statement.as_str()).collect();
    assert_eq!(statements, ["Send the first email", "Pay the printer"]);
    let registry = registry.read().unwrap();
    // The note goes to Nodex as is; the payment's card asks for what the meeting didn't say.
    let note = registry
        .card(follow_ups::command(&cards[0]).unwrap().into())
        .unwrap();
    assert_eq!(
        (note.command.id, note.command.action.as_str()),
        (cards[0].id, "note")
    );
    assert!(note.missing.is_empty());
    let payment = registry
        .card(follow_ups::command(&cards[1]).unwrap().into())
        .unwrap();
    assert_eq!(payment.command.payload["amountCents"], 5_000_000);
    assert_eq!(payment.command.payload["dueDate"], "2026-12-11");
    assert_eq!(payment.missing, ["fromAccountId"]);
    follow_ups::settle(store.as_ref(), cards[0].id, true, None).unwrap();
    follow_ups::settle(store.as_ref(), cards[1].id, false, None).unwrap();
    assert!(store.pending_follow_ups().unwrap().is_empty());
    drop(registry);

    drop((meetings, outbox, store, reopened)); // closes the database before its folder goes
    std::fs::remove_dir_all(root).unwrap();
}
