//! Meetings search (RF-32): a `#tag` finds the meetings with that label and also those of that meeting type,
//! whatever the case typed.

use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::modules::meetings::model::NewMeeting;
use nexus_lib::modules::meetings::search::fts_query;
use nexus_lib::ports::meeting_directory::MeetingDirectory;
use nexus_lib::ports::meeting_library::MeetingLibrary;
use nexus_lib::ports::meeting_store::MeetingStore;
use uuid::Uuid;

use common::FakeSecrets;
mod common;

#[test]
fn a_tag_matches_meeting_types_as_well_as_labels() {
    let root = std::env::temp_dir().join(format!("nexus-search-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let store = SqlCipherStore::open(&root.join("nexus.db"), &FakeSecrets::default()).unwrap();
    let meeting = |started_at_ms| {
        let id = Uuid::new_v4();
        let new = NewMeeting {
            id,
            started_at_ms,
            language: "en".into(),
            context: "Zoom".into(),
        };
        store.begin(&new).unwrap();
        id
    };
    let standup = meeting(1_000);
    let client = meeting(2_000);
    store
        .set_meeting_types(standup, &["Standup".into()])
        .unwrap();
    store.set_labels(client, &["cliente-acme".into()]).unwrap();

    let found = |typed: &str| -> Vec<Uuid> {
        let query = fts_query(typed).unwrap();
        MeetingLibrary::search(&store, &query)
            .unwrap()
            .into_iter()
            .map(|m| m.id)
            .collect()
    };
    assert_eq!(found("#Standup"), vec![standup]);
    assert_eq!(found("#standup"), vec![standup]);
    assert_eq!(found("#cliente-acme"), vec![client]);
}
