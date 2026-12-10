use serde::Serialize;

use crate::bar::ShortcutError;
use crate::core::registry::CommandError;
use crate::ports::PortError;
use crate::settings::SettingsError;

/// For commands that can fail in both layers. Each already serializes as `{ code, detail }`.
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum ErrorDto {
    Port(PortError),
    Command(CommandError),
    Settings(SettingsError),
    Shortcut(ShortcutError),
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

impl From<SettingsError> for ErrorDto {
    fn from(e: SettingsError) -> Self {
        Self::Settings(e)
    }
}

impl From<ShortcutError> for ErrorDto {
    fn from(e: ShortcutError) -> Self {
        Self::Shortcut(e)
    }
}
