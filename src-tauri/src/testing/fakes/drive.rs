//! The fake Google Drive (RF-66, RNF-07): files in memory, connected without a browser. While a test run is on, the
//! backup reads and writes its settings here too, so a run never changes the person's backup key.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

use async_trait::async_trait;

use crate::core::settings::BackupSettings;
use crate::ports::PortError;
use crate::ports::backup::{BackupDrive, DriveFile};

pub const ACCOUNT: &str = "tester@example.com";

#[derive(Default)]
pub struct FakeDrive {
    state: Mutex<State>,
    /// The test run's backup settings.
    pub settings: Mutex<BackupSettings>,
}

#[derive(Default)]
struct State {
    connected: bool,
    /// `drive_down`: every call fails as unreachable.
    down: bool,
    files: BTreeMap<String, Stored>,
    next: u64,
}

struct Stored {
    file: DriveFile,
    parent: String,
    folder: bool,
    bytes: Vec<u8>,
}

impl FakeDrive {
    pub fn set_down(&self, down: bool) {
        self.state.lock().unwrap().down = down;
    }

    fn reach(&self) -> Result<std::sync::MutexGuard<'_, State>, PortError> {
        let state = self.state.lock().unwrap();
        if state.down {
            return Err(PortError::Unavailable("fake drive is down".into()));
        }
        Ok(state)
    }
}

impl State {
    fn add(&mut self, name: &str, parent: &str, folder: bool, bytes: Vec<u8>) -> DriveFile {
        self.next += 1;
        let file = DriveFile {
            id: format!("fake-{}", self.next),
            name: name.to_string(),
            size: bytes.len() as u64,
            created: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        };
        let stored = Stored {
            file: file.clone(),
            parent: parent.to_string(),
            folder,
            bytes,
        };
        self.files.insert(file.id.clone(), stored);
        file
    }
}

#[async_trait]
impl BackupDrive for FakeDrive {
    async fn connect(
        &self,
        _open: &(dyn for<'u> Fn(&'u str) + Send + Sync),
    ) -> Result<String, PortError> {
        self.reach()?.connected = true;
        Ok(ACCOUNT.into())
    }

    fn account(&self) -> Result<Option<String>, PortError> {
        Ok(self.state.lock().unwrap().connected.then(|| ACCOUNT.into()))
    }

    async fn disconnect(&self) -> Result<(), PortError> {
        self.state.lock().unwrap().connected = false;
        Ok(())
    }

    async fn folder(&self, name: &str, parent: Option<&str>) -> Result<String, PortError> {
        let mut state = self.reach()?;
        let parent = parent.unwrap_or("root");
        let found = state
            .files
            .values()
            .find(|s| s.folder && s.parent == parent && s.file.name == name);
        if let Some(found) = found {
            return Ok(found.file.id.clone());
        }
        Ok(state.add(name, parent, true, Vec::new()).id)
    }

    async fn list(&self, folder: &str) -> Result<Vec<DriveFile>, PortError> {
        let state = self.reach()?;
        Ok(state
            .files
            .values()
            .filter(|s| s.parent == folder)
            .map(|s| s.file.clone())
            .collect())
    }

    async fn upload(&self, folder: &str, name: &str, path: &Path) -> Result<DriveFile, PortError> {
        let bytes = std::fs::read(path).map_err(|e| PortError::Failed(e.to_string()))?;
        Ok(self.reach()?.add(name, folder, false, bytes))
    }

    async fn download(&self, id: &str) -> Result<Vec<u8>, PortError> {
        let state = self.reach()?;
        state
            .files
            .get(id)
            .map(|s| s.bytes.clone())
            .ok_or_else(|| PortError::Failed("drive: 404".into()))
    }

    async fn delete(&self, id: &str) -> Result<(), PortError> {
        self.reach()?.files.remove(id);
        Ok(())
    }
}
