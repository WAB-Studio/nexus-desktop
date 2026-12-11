use std::sync::Arc;

use keyring::{Entry, Error};
use tauri::{App, Manager};

use crate::ports::{PortError, SecretStore};

/// Keys and tokens in the system credential store: Windows Credential Manager (RNF-05).
pub struct KeyringSecretStore {
    service: String,
}

impl KeyringSecretStore {
    /// `service` groups every secret of the app, e.g. the app identifier.
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }

    fn entry(&self, key: &str) -> Result<Entry, PortError> {
        Entry::new(&self.service, key).map_err(failed)
    }
}

impl SecretStore for KeyringSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>, PortError> {
        match self.entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(failed(e)),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), PortError> {
        self.entry(key)?.set_password(value).map_err(failed)
    }

    fn delete(&self, key: &str) -> Result<(), PortError> {
        match self.entry(key)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(failed(e)),
        }
    }
}

fn failed(e: Error) -> PortError {
    PortError::Failed(e.to_string())
}

/// Registers the app's `Arc<dyn SecretStore>`; the store and the session read it, so it goes first.
pub fn setup(app: &App) {
    let secrets: Arc<dyn SecretStore> = Arc::new(KeyringSecretStore::new(&app.config().identifier));
    app.manage(secrets);
}

/// The real Windows Credential Manager (CI runs on Windows), under a service of its own so the app's entries are
/// never touched.
#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// RNF-05: a key saved by one run is read by the next store, as after an update's restart, and is not a
    /// session-only credential that a sign-out or reboot would drop.
    #[test]
    fn a_saved_key_outlives_its_store() {
        let service = "com.wabstudio.nexus.persist-test";
        KeyringSecretStore::new(service)
            .set("deepgram.key", "dg-test-key")
            .unwrap();
        let persistence = Entry::new(service, "deepgram.key")
            .unwrap()
            .inner
            .get_attributes()
            .unwrap()["persistence"]
            .clone();
        let next = KeyringSecretStore::new(service);
        let read = next.get("deepgram.key");
        next.delete("deepgram.key").unwrap();
        assert_eq!(read.unwrap().as_deref(), Some("dg-test-key"));
        assert_ne!(persistence, "Session");
        assert_eq!(next.get("deepgram.key").unwrap(), None);
    }
}
