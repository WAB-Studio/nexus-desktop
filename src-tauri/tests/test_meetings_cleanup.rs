//! RNF-07: the meetings a test run recorded are deleted when it ends, also one an older version left behind (found
//! by the fake Deepgram's line); the person's own meetings stay.

use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::modules::meetings::model::{NewMeeting, Transcription, Turn};
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::testing::fakes::FAKE_OPENING;
use uuid::Uuid;

use common::FakeSecrets;
mod common;

fn begin(store: &SqlCipherStore) -> Uuid {
    let id = Uuid::new_v4();
    let meeting = NewMeeting {
        id,
        started_at_ms: 1_000,
        language: "en".into(),
        context: "Zoom".into(),
    };
    store.begin(&meeting).unwrap();
    id
}

#[test]
fn test_meetings_are_deleted_and_real_ones_stay() {
    let root = std::env::temp_dir().join(format!("nexus-test-meetings-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let store = SqlCipherStore::open(&root.join("nexus.db"), &FakeSecrets::default()).unwrap();

    // Left by a version that didn't mark them: only its transcript tells.
    let old = begin(&store);
    let turn = Turn {
        ordinal: 0,
        channel: Some(0),
        speaker_label: "speaker_0".into(),
        start_ms: 500,
        end_ms: 4_000,
        text: FAKE_OPENING.into(),
        confidence: None,
    };
    let transcription = Transcription {
        language: "en".into(),
        model: "nova-3".into(),
        audio_sha256: "0".repeat(64),
        artifacts: Vec::new(),
        turns: vec![turn],
    };
    store.save_transcription(old, &transcription).unwrap();
    let real = begin(&store);
    store.set_test_run(Some(1));
    let recorded = begin(&store);
    store.set_test_run(None);

    assert_eq!(store.forget_test_meetings(FAKE_OPENING).unwrap(), 2);
    assert!(!store.exists(old).unwrap());
    assert!(!store.exists(recorded).unwrap());
    assert!(store.exists(real).unwrap());
}
