use super::PortError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProcessInfo {
    pub pid: u32,
    pub parent: u32,
    /// Executable file name, as the OS reports it (`Zoom.exe`).
    pub name: String,
}

/// A visible top-level window.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowInfo {
    pub pid: u32,
    pub title: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AppSnapshot {
    pub processes: Vec<ProcessInfo>,
    pub windows: Vec<WindowInfo>,
    /// Processes currently capturing from a microphone.
    pub mic_users: Vec<u32>,
}

/// What is running right now, to tell whether a meeting app is in a call (RF-27).
pub trait AppProbe: Send + Sync {
    fn snapshot(&self) -> Result<AppSnapshot, PortError>;
}
