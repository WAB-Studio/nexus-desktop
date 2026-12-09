use serde::Serialize;

use crate::core::registry::CommandError;
use crate::ports::PortError;

/// Error as the UI receives it, always `{ code, detail }`; the UI translates the `code`.
#[derive(Debug, Serialize)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum ErrorDto {
    Unavailable(String),
    Failed(String),
    #[serde(untagged)]
    Command(CommandError),
}

impl From<PortError> for ErrorDto {
    fn from(e: PortError) -> Self {
        match e {
            PortError::Unavailable(detail) => Self::Unavailable(detail),
            PortError::Failed(detail) => Self::Failed(detail),
        }
    }
}

impl From<CommandError> for ErrorDto {
    fn from(e: CommandError) -> Self {
        Self::Command(e)
    }
}
