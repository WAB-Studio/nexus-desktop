//! RF-12, RF-15, RF-36: a Realtime insert becomes an Inbox delivery with Accept, Edit and Reject; accepting it from
//! the notification and again from the view reaches HomeFund once.

use common::FakeSecrets;
mod common;

use std::fs;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::adapters::supabase::realtime::{Frame, parse};
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::Outbox;
use nexus_lib::modules::homefund::inbox::{self, Choice, Delivery};
use nexus_lib::ports::{ModuleConnector, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

#[derive(Default)]
struct FakeHomeFund(Mutex<Vec<Command>>);

#[async_trait]
impl ModuleConnector for FakeHomeFund {
    fn module(&self) -> &'static str {
        "homefund"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        self.0.lock().unwrap().push(command.clone());
        Ok(Value::Null)
    }
}

#[test]
fn realtime_delivery_is_accepted_once() {
    let id = Uuid::new_v4();
    // As Supabase Realtime sends a postgres_changes insert.
    let message = json!({
        "topic": "realtime:nexus",
        "event": "postgres_changes",
        "ref": null,
        "payload": {
            "ids": [1],
            "data": {
                "type": "INSERT",
                "schema": "finances",
                "table": "ingest_deliveries",
                "commit_timestamp": "2026-12-09T15:00:00Z",
                "record": {
                    "id": id,
                    "status": "pending",
                    "raw_text": "Bancolombia: compraste $41.000,00 en ARA",
                    "proposed_amount_cents": 4100000,
                    "proposed_description": "Ara"
                }
            }
        }
    });
    let Some(Frame::Inserted(record)) = parse(&message.to_string()) else {
        panic!("not an insert");
    };
    let delivery = Delivery::from_record(&record).unwrap();
    assert_eq!(delivery.id, id);

    let notification = delivery.notification();
    assert_eq!(notification.title, "Ara");
    let choices: Vec<_> = notification
        .actions
        .iter()
        .map(|a| Choice::parse(&a.id).unwrap())
        .collect();
    assert_eq!(
        choices,
        [Choice::Accept(id), Choice::Edit(id), Choice::Reject(id)]
    );

    let dir = std::env::temp_dir().join(format!("nexus-test-{}", Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let store =
        Arc::new(SqlCipherStore::open(&dir.join("nexus.db"), &FakeSecrets::default()).unwrap());
    let homefund = Arc::new(FakeHomeFund::default());
    let outbox = Outbox::new(store);
    outbox.connect(homefund.clone());

    block_on(async {
        // Accept on the notification, then again in the Inbox view before it refreshed.
        outbox.confirm(&inbox::accept(id)).await.unwrap();
        outbox.confirm(&inbox::accept(id)).await.unwrap();
    });

    let sent = homefund.0.lock().unwrap().clone();
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].action, "accept_delivery");
    assert_eq!(sent[0].payload, json!({ "id": id }));
    drop(outbox);
    fs::remove_dir_all(dir).unwrap();
}

/// RF-39: a Retry of a recipient's save whose answer was lost is the same command, so HomeFund never gets it twice.
#[test]
fn saving_a_recipient_again_is_the_same_command() {
    let recipient = |name| json!({ "identifier": "3001234567", "name": name, "kind": "person" });
    let first = inbox::save_recipient(recipient("Ana"));
    assert_eq!(first.id, inbox::save_recipient(recipient("Ana")).id);
    // Corrected before the retry: still the same recipient.
    assert_eq!(first.id, inbox::save_recipient(recipient("Ana M")).id);
    let other = json!({ "identifier": "3007654321", "name": "Ana", "kind": "person" });
    assert_ne!(first.id, inbox::save_recipient(other).id);
}
