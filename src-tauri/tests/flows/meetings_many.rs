//! Three meetings at once (RF-29 to RF-32): Meet, Teams and Discord recorded together, the PC asleep in the middle
//! of Meet, Deepgram failing an upload, Nodex down and Nexus restarted. Each channel is joined in order and paid for
//! once, "me" is always the mic and the others the app's audio, each mic line lands in the meeting it was said in,
//! and each meeting's note reaches Nodex exactly once.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use async_trait::async_trait;
use hound::{SampleFormat, WavSpec, WavWriter};
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::Outbox;
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules;
use nexus_lib::modules::meetings::detect::MeetingApp;
use nexus_lib::modules::meetings::manifest::{self, Manifest, Pause};
use nexus_lib::modules::meetings::note;
use nexus_lib::modules::meetings::processing::{Job, Ports, process};
use nexus_lib::modules::meetings::renote::{self, NotePorts};
use nexus_lib::modules::meetings::service::Meetings;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use nexus_lib::ports::extractor::Extractor;
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::ports::transcription::{Transcriber, Utterance};
use nexus_lib::ports::{ModuleConnector, PortError, Store};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

const T0: u64 = 1_765_000_000_000;
const RATE: u32 = 100;
/// Samples per chunk the test writes: the app channel has two, the mic one.
const CHUNK: usize = 250;

/// What each channel of a meeting says, on its recording's clock: `(start_ms, speaker, text)`.
type Said = [(u64, u32, &'static str)];

struct Planned {
    manifest: Manifest,
    app: &'static Said,
    mic: &'static Said,
}

fn plan() -> Vec<Planned> {
    let manifest = |app, title: &str, start, end| Manifest {
        id: note::new_id(),
        app,
        title: title.into(),
        process_id: 1,
        started_at_ms: T0 + start,
        ended_at_ms: Some(T0 + end),
        server: (app == MeetingApp::Discord).then(|| "Acme".into()),
        language: None,
        paused_ms: 0,
        pauses: Vec::new(),
        test: false,
    };
    // The PC slept 10 minutes, 30 s into Meet; Teams and Discord began after it woke.
    let mut meet = manifest(MeetingApp::Meet, "Meet - abc-defg-hij", 0, 1_200_000);
    meet.pauses = vec![Pause {
        at_ms: T0 + 30_000,
        ms: 600_000,
    }];
    meet.paused_ms = 600_000;
    vec![
        Planned {
            manifest: meet,
            app: &[
                (5_000, 0, "Welcome to the standup."),
                (60_000, 1, "Back after the break."),
            ],
            // 150 s into Meet's audio is 750 s on the wall clock: during Teams.
            mic: &[
                (10_000, 0, "Morning all."),
                (150_000, 0, "Answer for Teams."),
            ],
        },
        Planned {
            manifest: manifest(MeetingApp::Teams, "Teams sync", 700_000, 1_000_000),
            app: &[(10_000, 3, "Teams question?")],
            mic: &[(50_000, 0, "Answer for Teams.")],
        },
        Planned {
            manifest: manifest(
                MeetingApp::Discord,
                "#general | Acme - Discord",
                800_000,
                900_000,
            ),
            app: &[(1_000, 2, "Discord hi.")],
            mic: &[(20_000, 0, "A line nobody can place.")],
        },
    ]
}

/// Sample `n` of a channel is `n + 1`: a gap, a repeat or chunks out of order show in the joined file.
fn record(dir: &Path, name: &str, chunks: usize) {
    let spec = WavSpec {
        channels: 1,
        sample_rate: RATE,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };
    for chunk in 0..chunks {
        let mut wav = WavWriter::create(dir.join(format!("{name}-{chunk:04}.wav")), spec).unwrap();
        for n in chunk * CHUNK..(chunk + 1) * CHUNK {
            wav.write_sample(n as i16 + 1).unwrap();
        }
        wav.finalize().unwrap();
    }
}

/// Answers each channel from the plan; Teams' mic upload is cut the first time (a 5xx).
struct FakeDeepgram {
    said: HashMap<String, (&'static Said, &'static Said)>,
    calls: Mutex<Vec<(String, bool)>>,
}

#[async_trait]
impl Transcriber for FakeDeepgram {
    async fn transcribe(
        &self,
        wav: &Path,
        diarize: bool,
        _: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        let meeting = wav
            .parent()
            .unwrap()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .to_string();
        // Uploaded as FLAC (RF-30).
        let samples: Vec<i16> = claxon::FlacReader::open(wav)
            .unwrap()
            .samples()
            .map(|s| s.unwrap() as i16)
            .collect();
        let chunks = if diarize { 2 } else { 1 };
        assert_eq!(
            samples,
            (1..=(chunks * CHUNK) as i16).collect::<Vec<_>>(),
            "stitched in order"
        );
        let first = !self
            .calls
            .lock()
            .unwrap()
            .contains(&(meeting.clone(), diarize));
        self.calls.lock().unwrap().push((meeting.clone(), diarize));
        let (app, mic) = self.said[&meeting];
        if !diarize && first && mic[0].2 == "Answer for Teams." {
            return Err(PortError::Unavailable(
                "Deepgram unreachable: answered 503".into(),
            ));
        }
        let said = if diarize { app } else { mic };
        Ok(said
            .iter()
            .map(|&(start_ms, speaker, text)| Utterance {
                start_ms,
                end_ms: start_ms + 2_000,
                // The mic isn't diarized.
                speaker: diarize.then_some(speaker),
                text: text.into(),
            })
            .collect())
    }
}

/// Places the mic lines: "Answer for Teams." was said in Teams, the unplaceable line is doubtful. Keeps every
/// placement question it was asked.
#[derive(Default)]
struct FakeClaude(Mutex<Vec<String>>);

#[async_trait]
impl Extractor for FakeClaude {
    async fn extract(&self, _: &str, text: &str, schema: &Value) -> Result<Value, PortError> {
        if schema["properties"].get("lines").is_none() {
            return Ok(json!({
                "abstract": "A meeting.", "title": "Sync", "summary": "They talked.",
                "decisions": [], "actions": [], "open_questions": [], "labels": []
            }));
        }
        self.0.lock().unwrap().push(text.into());
        let teams = text.starts_with("This meeting (teams");
        let (_, mic) = text.split_once("The user's microphone:\n").unwrap();
        let lines: Vec<Value> = mic
            .lines()
            .map(|line| {
                let n: usize = line[1..line.find(' ').unwrap()].parse().unwrap();
                let place = match () {
                    _ if line.contains("Answer for Teams.") && teams => "here",
                    _ if line.contains("Answer for Teams.") => "elsewhere",
                    _ => "doubtful",
                };
                json!({ "n": n, "place": place })
            })
            .collect();
        Ok(json!({ "lines": lines }))
    }
}

/// Nodex: every note it took, by command id.
#[derive(Default)]
struct FakeNodex(Mutex<Vec<Uuid>>);

#[async_trait]
impl ModuleConnector for FakeNodex {
    fn module(&self) -> &'static str {
        "nodex"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        self.0.lock().unwrap().push(command.id);
        Ok(json!({ "id": format!("note-{}", command.id) }))
    }
}

struct NoAudio;

impl AudioCapture for NoAudio {
    fn open(&self, _: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        Err(PortError::Failed("no audio in this test".into()))
    }
}

fn open(root: &Path, secrets: &crate::common::FakeSecrets) -> Arc<SqlCipherStore> {
    Arc::new(SqlCipherStore::open(&root.join("nexus.db"), secrets).unwrap())
}

fn ports<'a>(
    store: &'a SqlCipherStore,
    outbox: &'a Outbox,
    registry: &'a RwLock<ModuleRegistry>,
    deepgram: &'a FakeDeepgram,
    claude: &'a FakeClaude,
) -> Ports<'a> {
    Ports {
        transcriber: deepgram,
        extractor: claude,
        registry,
        outbox,
        store,
        library: store,
        summarise: true,
        chosen: Vec::new(),
        suggest_labels: true,
        nodex: true,
    }
}

#[test]
fn three_meetings_through_cuts_a_sleep_and_a_restart() {
    let root = std::env::temp_dir().join(format!("nexus-many-{}", Uuid::new_v4()));
    let meetings_root = root.join("meetings");
    let plan = plan();
    let mut jobs = Vec::new();
    for p in &plan {
        let dir: PathBuf = meetings_root.join(p.manifest.id.to_string());
        std::fs::create_dir_all(&dir).unwrap();
        manifest::write(&dir, &p.manifest).unwrap();
        record(&dir, "app", 2);
        record(&dir, "mic", 1);
        jobs.push(Job {
            dir,
            manifest: p.manifest.clone(),
        });
    }
    let [meet, teams, discord] = [0, 1, 2].map(|i| plan[i].manifest.id);
    let deepgram = FakeDeepgram {
        said: plan
            .iter()
            .map(|p| (p.manifest.id.to_string(), (p.app, p.mic)))
            .collect(),
        calls: Mutex::default(),
    };
    let claude = FakeClaude::default();
    let nodex = Arc::new(FakeNodex::default());
    let secrets = crate::common::FakeSecrets::default();
    let registry = RwLock::new(modules::registry(&root.join("config")));

    {
        let store = open(&root, &secrets);
        let outbox = Outbox::new(store.clone());
        let ports = ports(&store, &outbox, &registry, &deepgram, &claude);
        // Deepgram cuts Teams' mic upload: the group waits, keeping what was already heard.
        assert!(matches!(
            block_on(process(&jobs, &ports)),
            Err(PortError::Unavailable(_))
        ));
        // Heard now, but Nodex is down: Meet's note waits.
        assert!(matches!(
            block_on(process(&jobs, &ports)),
            Err(PortError::Unavailable(_))
        ));
        assert!(store.is_summarised(meet).unwrap());
        // Nexus closes here.
    }

    // R-MEET-02: after the restart Meet is no longer processed, so its note waited for nobody and was never sent.
    let store = open(&root, &secrets);
    assert_eq!(store.notes_waiting().unwrap(), [meet]);
    let mut meetings = Meetings::new(meetings_root.clone(), Arc::new(NoAudio), store.clone());
    let [group] = &meetings.take_jobs()[..] else {
        panic!("Teams and Discord go back to processing together");
    };
    let mut recovered: Vec<Uuid> = group.iter().map(|job| job.manifest.id).collect();
    recovered.sort();
    let mut expected = vec![teams, discord];
    expected.sort();
    assert_eq!(recovered, expected);

    let outbox = Outbox::new(store.clone());
    outbox.connect(nodex.clone());
    let ports = ports(&store, &outbox, &registry, &deepgram, &claude);
    for _ in 0..2 {
        block_on(process(group, &ports)).unwrap();
        // What `note_wait` does in the background.
        for id in store.notes_waiting().unwrap() {
            let sent = block_on(store.history()).unwrap();
            let note_ports = NotePorts {
                store: store.as_ref(),
                library: store.as_ref(),
                registry: &registry,
                outbox: &outbox,
                sent: &sent,
            };
            block_on(renote::replace(&meetings_root, id, &note_ports)).unwrap();
            store.note_waits(id, false).unwrap();
        }
    }
    for id in [meet, teams, discord] {
        let _ = meetings.processed(id);
    }

    // Exactly one note per meeting, each with the meeting's id.
    let mut notes = nodex.0.lock().unwrap().clone();
    notes.sort();
    let mut all = vec![meet, teams, discord];
    all.sort();
    assert_eq!(notes, all);

    // Each channel paid for once; only Teams' cut mic upload went twice.
    let calls = deepgram.calls.lock().unwrap().clone();
    for id in [meet, teams, discord] {
        for diarize in [true, false] {
            let n = calls
                .iter()
                .filter(|c| **c == (id.to_string(), diarize))
                .count();
            let cut = id == teams && !diarize;
            assert_eq!(n, if cut { 2 } else { 1 }, "{id} diarize={diarize}");
        }
    }

    // "Me" is the mic, the others the app's audio with Deepgram's voices; turns in time order.
    for (p, id) in plan.iter().zip([meet, teams, discord]) {
        let turns = store.turns(id).unwrap();
        for (n, turn) in turns.iter().enumerate() {
            assert_eq!(turn.ordinal as usize, n);
            let from_app = p.app.iter().find(|s| s.2 == turn.text);
            match turn.channel {
                Some(0) => assert_eq!(
                    turn.speaker_label,
                    format!("ch0:speaker_{}", from_app.unwrap().1)
                ),
                Some(1) => {
                    assert_eq!(turn.speaker_label, "ch1:speaker_0");
                    assert!(p.mic.iter().any(|s| s.2 == turn.text));
                }
                other => panic!("channel {other:?}"),
            }
        }
        assert!(turns.windows(2).all(|w| w[0].start_ms <= w[1].start_ms));
    }
    let texts = |id| {
        store
            .turns(id)
            .unwrap()
            .into_iter()
            .map(|t| (t.text, t.confidence))
            .collect::<Vec<_>>()
    };
    // R-MEET-03: after Meet's sleep its audio runs 10 minutes behind the wall clock; the Teams answer was taken
    // for an early Meet line, never asked about, and kept in Meet as said there.
    assert!(
        !texts(meet).iter().any(|(t, _)| t == "Answer for Teams."),
        "{:?}",
        texts(meet)
    );
    assert!(texts(meet).contains(&("Morning all.".into(), None)));
    assert!(texts(teams).contains(&("Answer for Teams.".into(), None)));
    assert!(texts(discord).contains(&("A line nobody can place.".into(), Some(0.0))));
    // Claude saw Meet's line and the others' on one wall clock: 150 s of audio + the 600 s asleep.
    let asked = claude.0.lock().unwrap().clone();
    let meet_asked = asked.iter().find(|t| t.contains("standup")).unwrap();
    assert!(
        meet_asked.contains("[00:12:30] ch1:speaker_0: Answer for Teams."),
        "{meet_asked}"
    );
    assert!(
        meet_asked.contains("[00:11:50] ch0:speaker_3: Teams question?"),
        "{meet_asked}"
    );

    drop((meetings, outbox, store));
    std::fs::remove_dir_all(root).unwrap();
}
