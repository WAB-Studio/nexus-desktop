//! Fakes shared by the flow tests.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::ports::{PortError, SecretStore};

/// The credential store, in memory.
#[derive(Default)]
pub struct FakeSecrets(Mutex<HashMap<String, String>>);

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

/// A fresh encrypted store in its own temp folder.
#[allow(dead_code)] // Each test file compiles this module on its own; not all of them open a store.
pub fn temp_store() -> Arc<SqlCipherStore> {
    let dir = std::env::temp_dir().join(format!("nexus-test-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    Arc::new(SqlCipherStore::open(&dir.join("nexus.db"), &FakeSecrets::default()).unwrap())
}
