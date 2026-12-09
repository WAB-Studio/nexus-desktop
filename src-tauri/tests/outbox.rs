//! Test plan, flow 2: Enter → outbox → send to the module → history; a retry does not duplicate.

use std::collections::HashMap;
use std::fs;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::{CommandStatus, Outbox};
use nexus_lib::ports::{ModuleConnector, PortError, SecretStore, Store};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

/// Fake app: does not respond the first time, then takes every command.
#[derive(Default)]
struct FlakyConnector {
    calls: AtomicUsize,
    delivered: Mutex<Vec<Uuid>>,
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
        self.delivered.lock().unwrap().push(command.id);
        Ok(Value::Null)
    }
}

#[derive(Default)]
struct FakeSecrets(Mutex<HashMap<String, String>>);

impl SecretStore for FakeSecrets {
    fn get(&self, key: &str) -> Result<Option<String>, PortError> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().remove(key);
        Ok(())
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
    let command = Command::new("test", "expense", json!({ "amount": 41000 }));

    block_on(async {
        // The module is down: the command is saved and stays pending.
        let first = outbox.confirm(&command).await;
        assert!(matches!(first, Err(PortError::Unavailable(_))));
        assert_eq!(
            store.pending_outbox().await.unwrap(),
            std::slice::from_ref(&command)
        );

        assert_eq!(outbox.retry().await.unwrap(), 0);
        // A second Enter and a second retry on the same command deliver nothing new.
        outbox.confirm(&command).await.unwrap();
        assert_eq!(outbox.retry().await.unwrap(), 0);

        assert_eq!(*connector.delivered.lock().unwrap(), [command.id]);
        let history = store.history().await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].command, command);
        assert_eq!(history[0].status, CommandStatus::Sent);
    });

    // Encrypted on disk (RNF-06): no plain SQLite header.
    let header = fs::read(&path).unwrap();
    assert!(!header.starts_with(b"SQLite format 3"));
    drop((outbox, store));
    fs::remove_dir_all(dir).unwrap();
}
