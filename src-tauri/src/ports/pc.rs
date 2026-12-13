//! What the bar's Claude may do on the PC itself (RF-71, RF-73): open things, handle windows, media, the
//! clipboard, typing and power. Behind a trait so the tests and the test MCP use a fake (RNF-07, RNF-15).

use serde::Deserialize;

use super::PortError;

/// What `open` found for a name.
#[derive(Debug, Clone, PartialEq)]
pub enum Opened {
    /// Started; the name it was started as.
    Opened(String),
    /// More than one fits: the person picks.
    Candidates(Vec<String>),
    NotFound,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WindowAction {
    Minimize,
    Maximize,
    Restore,
    /// To the next monitor, keeping its place and size there.
    OtherMonitor,
    /// Only after the person's yes on a card.
    Close,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaKey {
    PlayPause,
    Next,
    Previous,
    VolumeUp,
    VolumeDown,
    Mute,
}

pub trait Computer: Send + Sync {
    /// A program, game, folder, file or web address, by name.
    fn open(&self, name: &str) -> Result<Opened, PortError>;
    /// `target`: an app's or a window title's words; `None` is the window in front before the bar opened. Returns
    /// the title of the window it acted on.
    fn window(&self, action: WindowAction, target: Option<&str>) -> Result<String, PortError>;
    fn media(&self, key: MediaKey) -> Result<(), PortError>;
    /// The speakers' volume, 0 to 100.
    fn set_volume(&self, percent: u8) -> Result<(), PortError>;
    /// The default microphone.
    fn mute_microphone(&self, muted: bool) -> Result<(), PortError>;
    fn clipboard(&self) -> Result<String, PortError>;
    fn set_clipboard(&self, text: &str) -> Result<(), PortError>;
    /// Into the window in front before the bar opened, never a password field.
    fn type_text(&self, text: &str) -> Result<(), PortError>;
    fn lock(&self) -> Result<(), PortError>;
    fn sleep(&self) -> Result<(), PortError>;
}
