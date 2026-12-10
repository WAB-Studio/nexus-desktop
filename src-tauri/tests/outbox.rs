//! Test plan, flow 2: Enter → outbox → send to the module → history; a retry does not duplicate, and a secret
//! reaches the module but never the history (RNF-09).

use common::FakeSecrets;
mod common;

use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::{CommandStatus, Outbox};
use nexus_lib::ports::{ModuleConnector, PortError, Store};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

/// Fake app: does not respond the first time, then takes every command.
#[derive(Default)]
struct FlakyConnector {
    calls: AtomicUsize,
    delivered: Mutex<Vec<(Uuid, Value)>>,
}

#[async_trait]
impl ModuleConnector for FlakyConnector {
    fn module(&self) -> &'static str {
        "test"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        if self.calls.fetch_add(1, Ordering::SeqCst) == 0 {
            return Err(PortError::Unavailable("down".into()));
        }
        let pin = command.payload["pin"].clone();
        self.delivered.lock().unwrap().push((command.id, pin));
        Ok(Value::Null)
    }

    fn secret_fields(&self, _action: &str) -> &'static [&'static str] {
        &["pin"]
    }
}

#[test]
fn confirmed_command_reaches_module_once() {
    let dir = std::env::temp_dir().join(format!("nexus-test-{}", Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("nexus.db");
    let store = Arc::new(SqlCipherStore::open(&path, &FakeSecrets::default()).unwrap());
    let connector = Arc::new(FlakyConnector::default());
    let outbox = Outbox::new(store.clone());
    outbox.connect(connector.clone());
    let command = Command::new("test", "expense", json!({ "amount": 41000, "pin": "4821" }));

    block_on(async {
        // The module is down: the error comes back and the history says failed.
        let first = outbox.confirm(&command).await;
        assert!(matches!(first, Err(PortError::Unavailable(_))));
        assert_eq!(
            store.history().await.unwrap()[0].status,
            CommandStatus::Failed
        );

        // Retry sends the same command; another Enter on it delivers nothing new.
        outbox.confirm(&command).await.unwrap();
        outbox.confirm(&command).await.unwrap();

        assert_eq!(
            *connector.delivered.lock().unwrap(),
            [(command.id, json!("4821"))]
        );
        let history = store.history().await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].command.payload, json!({ "amount": 41000 }));
        assert_eq!(history[0].status, CommandStatus::Sent);
    });

    // Encrypted on disk (RNF-06): no plain SQLite header.
    let header = fs::read(&path).unwrap();
    assert!(!header.starts_with(b"SQLite format 3"));
    drop((outbox, store));
    fs::remove_dir_all(dir).unwrap();
}
