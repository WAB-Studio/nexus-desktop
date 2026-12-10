//! RF-30, RF-36: a missing Deepgram key is notified once, and only when a recording that just ended needs it.
//! Meetings already waiting at a start or an update, and every retry, stay in the Meetings view.

mod common;

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use common::FakeSecrets;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::notices::Notices;
use nexus_lib::modules::meetings::notice::{self, NO_KEY};
use nexus_lib::ports::{NoticeMemory, Notification, Notifier, PortError};

#[derive(Default)]
struct CountingNotifier(AtomicUsize);

impl Notifier for CountingNotifier {
    fn notify(&self, _: Notification) -> Result<(), PortError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

impl CountingNotifier {
    fn count(&self) -> usize {
        self.0.load(Ordering::SeqCst)
    }
}

/// A start of Nexus: the same database, a fresh notifier.
fn start(db: &Path, secrets: &FakeSecrets) -> (Arc<CountingNotifier>, Notices) {
    let memory: Arc<dyn NoticeMemory> = Arc::new(SqlCipherStore::open(db, secrets).unwrap());
    let notifier = Arc::new(CountingNotifier::default());
    (notifier.clone(), Notices::new(notifier, memory))
}

#[test]
fn a_missing_key_is_notified_once_and_only_for_a_new_recording() {
    let dir = std::env::temp_dir().join(format!("nexus-notices-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let (db, secrets) = (dir.join("nexus.db"), FakeSecrets::default());
    let run_started = 1_000_000_000;
    // Five meetings recorded before this run, waiting for the key.
    let waiting: Vec<Option<u64>> = (1..=5).map(|i| Some(run_started - i * 60_000)).collect();

    // Restart: each waiting meeting is its own group, retried again and again.
    let (notifier, notices) = start(&db, &secrets);
    for _retry in 0..3 {
        for ended in &waiting {
            notice::missing_key(&notices, false, &[*ended], run_started);
        }
    }
    assert_eq!(notifier.count(), 0, "meetings already waiting never notify");

    // A new recording finishes without a key: one notification; its retries and a second one right after add none.
    let new = Some(run_started + 5_000);
    for _retry in 0..3 {
        notice::missing_key(&notices, false, &[new], run_started);
    }
    notice::missing_key(&notices, false, &[Some(run_started + 6_000)], run_started);
    assert_eq!(notifier.count(), 1);

    // An update restarts Nexus with everything still waiting: remembered in the store, so nothing again.
    drop(notices);
    let (notifier, notices) = start(&db, &secrets);
    notice::missing_key(&notices, false, &[new], run_started);
    assert_eq!(notifier.count(), 0, "a restart doesn't repeat it");

    // A key is saved, later removed: the next recording without one is a new condition.
    notices.resolved(NO_KEY);
    notice::missing_key(&notices, false, &[Some(run_started + 9_000)], run_started);
    assert_eq!(notifier.count(), 1);

    drop(notices);
    std::fs::remove_dir_all(dir).unwrap();
}
