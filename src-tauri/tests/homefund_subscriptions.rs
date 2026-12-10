//! RF-46: with the fake HomeFund's `list_subscriptions`, a renewal two days ahead and a price rise are told once,
//! as a notification and an Inbox item, and never again on the next check or after a restart.

mod common;

use std::path::Path;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use common::FakeSecrets;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::command::Command;
use nexus_lib::core::notices::Notices;
use nexus_lib::modules::homefund::{self, subscriptions};
use nexus_lib::ports::{
    InboxNotes, ModuleConnector, NoticeMemory, Notification, Notifier, PortError,
};
use serde_json::Value;
use tauri::async_runtime::block_on;

/// The fake HomeFund's answer, from the same fixtures the test MCP serves.
fn fixture() -> Value {
    let all: Value = serde_json::from_str(include_str!("../src/testing/fixtures.json")).unwrap();
    all["homefund"]["answers"]["list_subscriptions"].clone()
}

struct FakeHomeFund(Value);

#[async_trait]
impl ModuleConnector for FakeHomeFund {
    fn module(&self) -> &'static str {
        homefund::ID
    }

    async fn execute(&self, _: &Command) -> Result<Value, PortError> {
        unreachable!("the check only reads")
    }

    async fn query(&self, tool: &str, _: Value) -> Result<Value, PortError> {
        assert_eq!(tool, "list_subscriptions");
        Ok(self.0.clone())
    }
}

#[derive(Default)]
struct Shown(Mutex<Vec<Notification>>);

impl Notifier for Shown {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        self.0.lock().unwrap().push(notification);
        Ok(())
    }
}

/// A start of Nexus: the same database, a fresh notifier.
fn start(db: &Path, secrets: &FakeSecrets) -> (Arc<Shown>, Notices, Arc<SqlCipherStore>) {
    let store = Arc::new(SqlCipherStore::open(db, secrets).unwrap());
    let memory: Arc<dyn NoticeMemory> = store.clone();
    let shown = Arc::new(Shown::default());
    (shown.clone(), Notices::new(shown, memory), store)
}

fn check(list: &Value, notices: &Notices, store: &SqlCipherStore) -> usize {
    block_on(subscriptions::check(
        &FakeHomeFund(list.clone()),
        notices,
        store,
        "2000-01-01",
        true,
    ))
    .unwrap()
}

fn bodies(store: &SqlCipherStore) -> Vec<String> {
    let mut bodies: Vec<_> = store.notes().unwrap().into_iter().map(|n| n.body).collect();
    bodies.sort();
    bodies
}

fn temp_db() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("nexus-subscriptions-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir.join("nexus.db")
}

#[test]
fn a_renewal_is_told_once_even_after_a_restart() {
    let (db, secrets, list) = (temp_db(), FakeSecrets::default(), fixture());
    let (shown, notices, store) = start(&db, &secrets);

    // HomeFund's own today (a Thursday): the stream renews on Saturday at a new price, the music only went up,
    // the cloud renews in ten days at the same price.
    assert_eq!(check(&list, &notices, &store), 2);
    assert_eq!(
        bodies(&store),
        [
            "Test music se renueva el 2026-12-28: $16.900 (antes $14.900)",
            "Test stream se renueva el sábado: $44.900 (antes $38.900)",
        ]
    );
    // Found together: one notification counts them.
    assert_eq!(shown.0.lock().unwrap().len(), 1);

    assert_eq!(check(&list, &notices, &store), 0);
    drop((notices, store));
    let (shown, notices, store) = start(&db, &secrets);
    assert_eq!(check(&list, &notices, &store), 0);
    assert!(shown.0.lock().unwrap().is_empty());

    // Dismissed in the Inbox, it doesn't come back either.
    let stream = store
        .notes()
        .unwrap()
        .into_iter()
        .find(|n| n.body.contains("stream"))
        .unwrap();
    store.dismiss_note(&stream.kind).unwrap();
    assert_eq!(check(&list, &notices, &store), 0);
    assert_eq!(store.notes().unwrap().len(), 1);
}

#[test]
fn a_price_rise_is_told_once_per_new_price() {
    let (db, secrets) = (temp_db(), FakeSecrets::default());
    let (shown, notices, store) = start(&db, &secrets);
    let only_music = |change: Value| {
        let mut list = fixture();
        let music = list["subscriptions"][1].clone();
        list["subscriptions"] = Value::Array(vec![music]);
        for (field, value) in change.as_object().unwrap() {
            list["subscriptions"][0][field] = value.clone();
        }
        list
    };

    // Up, with the renewal far away: told as a price rise.
    let raised = only_music(serde_json::json!({}));
    assert_eq!(check(&raised, &notices, &store), 1);
    let first = shown.0.lock().unwrap()[0].clone();
    assert_eq!(first.title, "Una suscripción subió de precio");
    assert_eq!(
        first.body,
        "Test music se renueva el 2026-12-28: $16.900 (antes $14.900)"
    );
    assert_eq!(check(&raised, &notices, &store), 0);

    // The same price charged again is no news; a newer, higher one is.
    let same = only_music(serde_json::json!({ "priceChange": null, "previousCents": 1690000 }));
    assert_eq!(check(&same, &notices, &store), 0);
    let higher = only_music(serde_json::json!({ "lastCents": 1890000, "previousCents": 1690000 }));
    assert_eq!(check(&higher, &notices, &store), 1);
    assert_eq!(shown.0.lock().unwrap().len(), 2);
}
