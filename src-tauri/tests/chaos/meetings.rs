//! Offline while two meetings record, the network flapping mid-group and a restart before the notes reach Nodex:
//! the meetings' background job still sends each note once and pays for each transcription once.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};

use async_trait::async_trait;
use nexus_lib::adapters::claude::ClaudeInterpreter;
use nexus_lib::adapters::deepgram::Deepgram;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::outbox::{CommandStatus, Outbox};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules;
use nexus_lib::modules::meetings::detect::MeetingApp;
use nexus_lib::modules::meetings::manifest::{self, Manifest};
use nexus_lib::modules::meetings::note;
use nexus_lib::modules::meetings::processing::{Job, Ports, process};
use nexus_lib::modules::meetings::renote::{self, NotePorts};
use nexus_lib::modules::meetings::service::Meetings;
use nexus_lib::ports::extractor::Extractor;
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::ports::{PortError, Store};
use rmcp::model::CallToolRequestParams;
use serde_json::{Value, json};
use tauri::Manager;
use tauri::test::MockRuntime;
use uuid::Uuid;

use crate::harness::{Chaos, Client, NoCapture, run, statuses};

/// Claude for the meetings: off while the `offline` scenario holds, and able to drop the network right after a
/// summary, as a flapping connection would.
struct FakeClaude {
    app: tauri::AppHandle<MockRuntime>,
    client: Arc<Client>,
    drop_after_summary: AtomicBool,
}

#[async_trait]
impl Extractor for FakeClaude {
    async fn extract(&self, _: &str, _: &str, schema: &Value) -> Result<Value, PortError> {
        if self.app.state::<ClaudeInterpreter>().offline() {
            return Err(PortError::Unavailable("offline".into()));
        }
        if schema["properties"].get("lines").is_some() {
            return Ok(json!({ "lines": [] }));
        }
        if self.drop_after_summary.swap(false, Ordering::SeqCst) {
            let Value::Object(args) = json!({ "name": "offline" }) else {
                unreachable!()
            };
            let params =
                CallToolRequestParams::new("set_scenario".to_string()).with_arguments(args);
            self.client.call_tool(params).await.unwrap();
        }
        Ok(json!({
            "abstract": "A test call.", "title": "Test call", "summary": "A test call.",
            "decisions": [], "actions": [], "open_questions": [], "labels": []
        }))
    }
}

/// The meetings' processing job, with Deepgram on its fake and Claude faked.
struct Processing {
    deepgram: Deepgram,
    claude: FakeClaude,
    registry: RwLock<ModuleRegistry>,
}

impl Processing {
    async fn run(
        &self,
        store: &SqlCipherStore,
        outbox: &Outbox,
        group: &[Job],
    ) -> Result<(), PortError> {
        let ports = Ports {
            transcriber: &self.deepgram,
            extractor: &self.claude,
            registry: &self.registry,
            outbox,
            store,
            library: store,
            summarise: true,
            chosen: Vec::new(),
            suggest_labels: false,
            nodex: true,
        };
        process(group, &ports).await
    }
}

/// One of `two_meetings`'s calls, recorded and ended: a minute of audio per channel.
fn record(root: &Path, app: MeetingApp, title: &str, start_ago_ms: u64) -> Uuid {
    let id = note::new_id();
    let dir = root.join(id.to_string());
    std::fs::create_dir_all(&dir).unwrap();
    let now = manifest::now_ms();
    let manifest = Manifest {
        id,
        app,
        title: title.into(),
        process_id: std::process::id(),
        started_at_ms: now - start_ago_ms,
        ended_at_ms: Some(now - start_ago_ms + 60_000),
        server: None,
        language: None,
        paused_ms: 0,
        pauses: Vec::new(),
        test: true,
    };
    manifest::write(&dir, &manifest).unwrap();
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 16_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    for channel in ["app", "mic"] {
        let path = dir.join(format!("{channel}-0000.wav"));
        let mut wav = hound::WavWriter::create(path, spec).unwrap();
        (0..16_000).for_each(|i| wav.write_sample((i % 300) as i16).unwrap());
        wav.finalize().unwrap();
    }
    id
}

/// What a start hands to the processing job: the two calls overlap, so they are one group.
fn start_jobs(root: &Path, store: &Arc<SqlCipherStore>) -> (Meetings, Vec<Job>) {
    let mut meetings = Meetings::new(root.to_path_buf(), Arc::new(NoCapture), store.clone());
    let mut groups = meetings.take_jobs();
    assert!(groups.len() <= 1, "{} groups", groups.len());
    let group = groups.pop().unwrap_or_default();
    (meetings, group)
}

fn ids(group: &[Job]) -> Vec<Uuid> {
    let mut ids: Vec<Uuid> = group.iter().map(|job| job.manifest.id).collect();
    ids.sort();
    ids
}

#[test]
fn offline_while_two_meetings_record_then_a_restart_mid_send() {
    run(async {
        let chaos = Chaos::start().await;
        let root = chaos.dir.join("meetings");
        let a = record(&root, MeetingApp::Zoom, "Test meeting A", 120_000);
        let b = record(&root, MeetingApp::Teams, "Test meeting B", 100_000);
        let mut both = vec![a, b];
        both.sort();
        let claude = FakeClaude {
            app: chaos.app.handle().clone(),
            client: chaos.client.clone(),
            drop_after_summary: AtomicBool::new(false),
        };
        let processing = Processing {
            deepgram: Deepgram::new(chaos.secrets.clone(), chaos.mcp.clone()),
            claude,
            registry: RwLock::new(modules::registry(&chaos.dir.join("config"))),
        };

        // Offline while they recorded: nothing is transcribed, summarised or written, and the group waits.
        chaos.scenario("offline").await;
        let store = chaos.open_store();
        let outbox = chaos.outbox(&store);
        let (meetings, group) = start_jobs(&root, &store);
        assert_eq!(ids(&group), both);
        let first = processing.run(&store, &outbox, &group).await;
        assert!(matches!(first, Err(PortError::Unavailable(_))), "{first:?}");
        assert_eq!(chaos.uploads().await, 0);
        assert!(store.history().await.unwrap().is_empty());

        // The network comes back and drops again right after the first summary: its note doesn't reach Nodex.
        chaos.scenario("fake").await;
        processing
            .claude
            .drop_after_summary
            .store(true, Ordering::SeqCst);
        let flapped = processing.run(&store, &outbox, &group).await;
        assert!(
            matches!(flapped, Err(PortError::Unavailable(_))),
            "{flapped:?}"
        );
        assert_eq!(statuses(&store).await, [CommandStatus::Failed]);
        let uploads = chaos.uploads().await;
        assert_eq!(uploads, 4, "each channel of each meeting once");

        // Nexus quits and starts again, with everything back: both meetings are still to process.
        drop((meetings, group, outbox, store));
        chaos.scenario("fake").await;
        let store = chaos.open_store();
        let outbox = chaos.outbox(&store);
        let (mut meetings, group) = start_jobs(&root, &store);
        // The summarised one's note waits for Nodex (`note_wait`); the other is still to process.
        let waiting = store.notes_waiting().unwrap();
        let mut seen = ids(&group);
        seen.extend(&waiting);
        seen.sort();
        assert_eq!(
            (waiting.len(), seen),
            (1, both.clone()),
            "a summarised meeting whose note never reached Nodex is lost"
        );

        // The background jobs drain on their own: the runtime's loop retries `process` until it answers Ok, and
        // `note_wait` sends each waiting note.
        let mut tries = 0;
        loop {
            let processed = processing.run(&store, &outbox, &group).await;
            for id in store.notes_waiting().unwrap() {
                let sent = store.history().await.unwrap();
                let ports = NotePorts {
                    store: store.as_ref(),
                    library: store.as_ref(),
                    registry: &processing.registry,
                    outbox: &outbox,
                    sent: &sent,
                };
                if renote::replace(&root, id, &ports).await.is_ok() {
                    store.note_waits(id, false).unwrap();
                }
            }
            if processed.is_ok() && store.notes_waiting().unwrap().is_empty() {
                break;
            }
            tries += 1;
            assert!(tries < 3, "never drained: {processed:?}");
        }
        for id in &both {
            let _ = meetings.processed(*id);
        }
        // A duplicate retry of the whole group sends and pays nothing more.
        processing.run(&store, &outbox, &group).await.unwrap();
        let notes = chaos.applied("nodex", "write_note").await;
        assert_eq!(notes.keys().copied().collect::<Vec<_>>(), both);
        assert!(notes.values().all(|&n| n == 1), "{notes:?}");
        assert_eq!(chaos.uploads().await, uploads, "nothing transcribed twice");
        assert_eq!(statuses(&store).await, [CommandStatus::Sent; 2]);
    });
}
