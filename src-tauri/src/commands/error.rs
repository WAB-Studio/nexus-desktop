use serde::Serialize;

use crate::core::registry::CommandError;
use crate::ports::PortError;

/// For commands that can fail in both layers. Each already serializes as `{ code, detail }`.
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum ErrorDto {
    Port(PortError),
    Command(CommandError),
}

impl From<PortError> for ErrorDto {
    fn from(e: PortError) -> Self {
        Self::Port(e)
    }
}

impl From<CommandError> for ErrorDto {
    fn from(e: CommandError) -> Self {
        Self::Command(e)
    }
}
