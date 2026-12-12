//! RF-66: where the encrypted backups go, the person's own Google Drive. A port because test mode swaps it for an
//! in-memory fake.

use std::path::Path;

use async_trait::async_trait;

use super::PortError;

/// A file in a Drive folder.
#[derive(Debug, Clone, PartialEq)]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    pub size: u64,
    /// ISO instant (RFC 3339, UTC).
    pub created: String,
}

#[async_trait]
pub trait BackupDrive: Send + Sync {
    /// Signs in (the browser through `open`, or nothing for a fake) and keeps the access; returns the account.
    async fn connect(
        &self,
        open: &(dyn for<'u> Fn(&'u str) + Send + Sync),
    ) -> Result<String, PortError>;
    /// The connected account, `None` when not connected.
    fn account(&self) -> Result<Option<String>, PortError>;
    /// Forgets the access on this PC only: the grant stays with Google (Gmail shares the OAuth client).
    async fn disconnect(&self) -> Result<(), PortError>;
    /// The folder `name` under `parent` (My Drive when `None`), created if missing; its id.
    async fn folder(&self, name: &str, parent: Option<&str>) -> Result<String, PortError>;
    /// The files in a folder.
    async fn list(&self, folder: &str) -> Result<Vec<DriveFile>, PortError>;
    /// Uploads the file at `path` as `name` into `folder`.
    async fn upload(&self, folder: &str, name: &str, path: &Path) -> Result<DriveFile, PortError>;
    async fn download(&self, id: &str) -> Result<Vec<u8>, PortError>;
    async fn delete(&self, id: &str) -> Result<(), PortError>;
}
