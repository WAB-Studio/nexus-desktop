//! RF-66: an encrypted daily copy of Nexus's local data in the person's own Google Drive. `keys` makes the key and
//! its phrase, `archive` the copy, `job` a run against Drive, `restore` puts a copy back; `runtime` wires them into
//! the app. Nothing secret is ever in a copy (the `SecretStore` stays on the PC) and only the public key is saved.

pub mod archive;
pub mod job;
pub mod keys;
pub mod restore;
pub mod runtime;

use serde::Serialize;

use crate::ports::PortError;

/// Reaches the UI as `{ code, detail }`; `code` is also what `BackupStatus.error` carries.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum BackupError {
    /// The words typed back are not the phrase's.
    #[error("the words don't match the phrase")]
    WrongWords,
    /// The phrase doesn't open the copy (or isn't a phrase).
    #[error("wrong phrase")]
    WrongPhrase,
    /// No network, or Drive didn't answer: the job retries.
    #[error("unavailable: {0}")]
    Unavailable(String),
    /// Drive's access was revoked or expired: only connecting again fixes it.
    #[error("sign in again: {0}")]
    SignInRequired(String),
    /// The person's Drive has no room left.
    #[error("drive full: {0}")]
    DriveFull(String),
    #[error("{0}")]
    Failed(String),
}

impl BackupError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::WrongWords => "wrong_words",
            Self::WrongPhrase => "wrong_phrase",
            Self::Unavailable(_) => "unavailable",
            Self::SignInRequired(_) => "sign_in_required",
            Self::DriveFull(_) => "drive_full",
            Self::Failed(_) => "failed",
        }
    }

    /// For the Sync view's row, which reads `PortError`s.
    pub fn port(&self) -> PortError {
        match self {
            Self::Unavailable(detail) => PortError::Unavailable(detail.clone()),
            Self::SignInRequired(detail) => PortError::SignInRequired(detail.clone()),
            other => PortError::Failed(other.to_string()),
        }
    }
}

impl From<PortError> for BackupError {
    fn from(e: PortError) -> Self {
        match e {
            PortError::Unavailable(detail) => Self::Unavailable(detail),
            PortError::SignInRequired(detail) => Self::SignInRequired(detail),
            PortError::Refused {
                code: "drive_full",
                detail,
            } => Self::DriveFull(detail),
            other => Self::Failed(other.to_string()),
        }
    }
}

impl From<std::io::Error> for BackupError {
    fn from(e: std::io::Error) -> Self {
        Self::Failed(format!("disk: {e}"))
    }
}

impl From<zip::result::ZipError> for BackupError {
    fn from(e: zip::result::ZipError) -> Self {
        Self::Failed(format!("zip: {e}"))
    }
}
