//! RF-42, RNF-10: a date range's export and delete cover the meetings (rows and folders) and TimeLog's activity,
//! keep what is outside the range, never take a recording that isn't finished, and stay deleted when a folder
//! can't be removed at once.

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::modules::meetings::detect::MeetingApp;
use nexus_lib::modules::meetings::import;
use nexus_lib::modules::meetings::manifest::{self, Manifest};
use nexus_lib::modules::meetings::model::NewMeeting;
use nexus_lib::modules::meetings::service::Meetings;
use nexus_lib::modules::timelog::event::{Activity, ActivityEvent};
use nexus_lib::ports::PortError;
use nexus_lib::ports::activity::ActivityStore;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use nexus_lib::ports::meeting_store::MeetingStore;
use uuid::Uuid;

const DAY: u64 = 86_400_000;
const FROM: u64 = 10 * DAY;
const TO: u64 = 11 * DAY - 1;

struct NoCapture;

impl AudioCapture for NoCapture {
    fn open(&self, _: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        Err(PortError::Failed("no audio in this test".into()))
    }
}

/// A meeting with its row and its folder; `ended` false is a recording still unfinished.
fn meeting(root: &Path, store: &SqlCipherStore, started_at_ms: u64, ended: bool) -> Uuid {
    let id = Uuid::new_v4();
    let new = NewMeeting {
        id,
        started_at_ms,
        language: "es".into(),
        context: "Zoom · Sync".into(),
    };
    store.begin(&new).unwrap();
    let dir = root.join(id.to_string());
    fs::create_dir_all(&dir).unwrap();
    let manifest = Manifest {
        id,
        app: MeetingApp::Zoom,
        title: "Sync".into(),
        process_id: 1,
        started_at_ms,
        ended_at_ms: ended.then_some(started_at_ms + 60_000),
        server: None,
        language: None,
        paused_ms: 0,
        pauses: Vec::new(),
        test: false,
    };
    manifest::write(&dir, &manifest).unwrap();
    id
}

fn at(ms: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_millis(ms)
}

fn activity(store: &SqlCipherStore, start_ms: u64) {
    let event = ActivityEvent {
        id: Uuid::new_v4(),
        start: at(start_ms),
        end: at(start_ms + 60_000),
        activity: Activity::Window {
            app: "code.exe".into(),
            title: "nexus".into(),
            url: None,
        },
    };
    store.save(&event).unwrap();
}

#[test]
fn a_range_delete_takes_that_ranges_meetings_and_activity_only() {
    let store = crate::common::temp_store();
    let root = std::env::temp_dir().join(format!("nexus-meetings-{}", Uuid::new_v4()));
    let inside = meeting(&root, &store, FROM + 1_000, true);
    let outside = meeting(&root, &store, TO + 1_000, true);
    let recording = meeting(&root, &store, FROM + 2_000, false);
    activity(&store, FROM + 5_000);
    activity(&store, TO + 5_000);
    let mut meetings = Meetings::new(root.clone(), Arc::new(NoCapture), store.clone());

    let export = serde_json::to_value(store.export(FROM as i64, TO as i64).unwrap()).unwrap();
    assert_eq!(export["meetings"].as_array().unwrap().len(), 2);
    assert_eq!(export["activity"].as_array().unwrap().len(), 1);

    let busy = meetings.busy();
    let deleted = store
        .delete(FROM as i64, TO as i64, &busy, |ids| {
            meetings.mark_deleted(ids)
        })
        .unwrap();
    meetings.forget_deleted(&deleted.meetings);

    assert_eq!(deleted.meetings, [inside]);
    assert!(!store.exists(inside).unwrap());
    assert!(!root.join(inside.to_string()).exists());
    for kept in [outside, recording] {
        assert!(store.exists(kept).unwrap());
        assert!(root.join(kept.to_string()).exists());
    }
    let left = store.between(UNIX_EPOCH, at(100 * DAY)).unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].start, at(TO + 5_000));
}

/// A file held open with no sharing, as another program can, so its folder can't be removed.
#[cfg(windows)]
fn hold_open(dir: &Path) -> fs::File {
    use std::os::windows::fs::OpenOptionsExt;
    fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(dir.join("manifest.json"))
        .unwrap()
}

#[cfg(windows)]
#[test]
fn a_deleted_meeting_whose_folder_was_held_open_stays_deleted_after_a_restart() {
    let store = crate::common::temp_store();
    let root = std::env::temp_dir().join(format!("nexus-meetings-{}", Uuid::new_v4()));
    let alone = meeting(&root, &store, TO + 1_000, true);
    let ranged = meeting(&root, &store, FROM + 1_000, true);
    for id in [alone, ranged] {
        // An old processed folder: the import at start would move it back into the store.
        let summary =
            r#"{"language":"es","title":"Sync","summary":"x","decisions":[],"tasks":[],"tags":[]}"#;
        fs::write(root.join(id.to_string()).join("summary.json"), summary).unwrap();
    }
    let mut meetings = Meetings::new(root.clone(), Arc::new(NoCapture), store.clone());
    let held: Vec<fs::File> = [alone, ranged]
        .iter()
        .map(|id| hold_open(&root.join(id.to_string())))
        .collect();

    meetings.delete(alone).unwrap();
    let busy = meetings.busy();
    let deleted = store
        .delete(FROM as i64, TO as i64, &busy, |ids| {
            meetings.mark_deleted(ids)
        })
        .unwrap();
    meetings.forget_deleted(&deleted.meetings);
    assert!(root.join(alone.to_string()).exists() && root.join(ranged.to_string()).exists());
    drop(held);

    // The next start.
    import::folders(&root, store.as_ref());
    let meetings = Meetings::new(root.clone(), Arc::new(NoCapture), store.clone());
    for id in [alone, ranged] {
        assert!(!store.exists(id).unwrap());
        assert!(!meetings.has(id));
        assert!(!root.join(id.to_string()).exists());
    }
}
