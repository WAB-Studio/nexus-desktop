//! RNF-07: while the test MCP is on, Deepgram points to its fake. A group with the person's meeting and a test run's
//! recording sends only the test recording; the person's meeting waits and is transcribed once the run ends.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use async_trait::async_trait;
use hound::{SampleFormat, WavSpec, WavWriter};
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::outbox::Outbox;
use nexus_lib::modules;
use nexus_lib::modules::meetings::detect::MeetingApp;
use nexus_lib::modules::meetings::manifest::{self, Manifest};
use nexus_lib::modules::meetings::processing::{Job, Ports, admitted, process};
use nexus_lib::ports::PortError;
use nexus_lib::ports::extractor::Extractor;
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::ports::transcription::{Transcriber, Utterance};
use serde_json::Value;
use tauri::async_runtime::block_on;
use uuid::Uuid;

/// Keeps the folder of every recording it was sent.
#[derive(Default)]
struct FakeDeepgram(Mutex<Vec<PathBuf>>);

#[async_trait]
impl Transcriber for FakeDeepgram {
    async fn transcribe(
        &self,
        audio: &Path,
        _diarize: bool,
        _language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        self.0
            .lock()
            .unwrap()
            .push(audio.parent().unwrap().to_path_buf());
        Ok(vec![Utterance {
            start_ms: 1_000,
            end_ms: 2_000,
            speaker: Some(0),
            text: "Hi.".into(),
        }])
    }
}

/// Transcribe only: Claude is never asked.
struct NoClaude;

#[async_trait]
impl Extractor for NoClaude {
    async fn extract(&self, _: &str, _: &str, _: &Value) -> Result<Value, PortError> {
        Err(PortError::Failed("Claude isn't asked here".into()))
    }
}

/// A recorded meeting with a second of the app channel; `test`: recorded by a test run.
fn meeting(root: &Path, started_at_ms: u64, test: bool) -> Job {
    let id = Uuid::new_v4();
    let dir = root.join(id.to_string());
    std::fs::create_dir_all(&dir).unwrap();
    let manifest = Manifest {
        id,
        app: MeetingApp::Zoom,
        title: "Weekly sync".into(),
        process_id: 1,
        started_at_ms,
        ended_at_ms: Some(started_at_ms + 60_000),
        server: None,
        language: None,
        paused_ms: 0,
        pauses: Vec::new(),
        test,
    };
    manifest::write(&dir, &manifest).unwrap();
    let spec = WavSpec {
        channels: 1,
        sample_rate: 100,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };
    let mut wav = WavWriter::create(dir.join("app-0000.wav"), spec).unwrap();
    for _ in 0..100 {
        wav.write_sample(7i16).unwrap();
    }
    wav.finalize().unwrap();
    Job { dir, manifest }
}

#[test]
fn the_persons_meeting_waits_for_the_test_run_to_end_and_never_reaches_the_fake() {
    let root = std::env::temp_dir().join(format!("nexus-test-mode-{}", Uuid::new_v4()));
    let meetings = root.join("meetings");
    std::fs::create_dir_all(&root).unwrap();
    let store = Arc::new(
        SqlCipherStore::open(
            &root.join("nexus.db"),
            &crate::common::FakeSecrets::default(),
        )
        .unwrap(),
    );
    let real = meeting(&meetings, 1_000_000, false);
    let test = meeting(&meetings, 2_000_000, true);
    let outbox = Outbox::new(store.clone());
    let registry = RwLock::new(modules::registry(&root.join("config")));
    let deepgram = FakeDeepgram::default();
    let ports = Ports {
        transcriber: &deepgram,
        extractor: &NoClaude,
        registry: &registry,
        outbox: &outbox,
        store: store.as_ref(),
        library: store.as_ref(),
        summarise: false,
        chosen: Vec::new(),
        suggest_labels: false,
        nodex: true,
    };

    // The test run is on: only its recording goes to the fake Deepgram.
    let (now, waiting) = admitted(vec![real.clone(), test.clone()], true);
    assert_eq!(
        now.iter().map(|j| j.manifest.id).collect::<Vec<_>>(),
        [test.manifest.id]
    );
    block_on(process(&now, &ports)).unwrap();
    assert_eq!(*deepgram.0.lock().unwrap(), std::slice::from_ref(&test.dir));
    assert!(!store.is_transcribed(real.manifest.id).unwrap());

    // The run ended: the person's meeting goes on as usual.
    let (now, left) = admitted(waiting, false);
    assert!(left.is_empty());
    block_on(process(&now, &ports)).unwrap();
    assert_eq!(*deepgram.0.lock().unwrap(), [test.dir, real.dir]);
    assert!(store.is_transcribed(real.manifest.id).unwrap());
    // The open database keeps its file on Windows; the temp folder is left to the system.
    let _ = std::fs::remove_dir_all(root);
}
