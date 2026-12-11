//! Focus mode (RF-59): what it needs from the OS, so the test MCP and the tests use fakes (RNF-07, RNF-15).

use super::PortError;

/// The processes running now, as cheap as the OS allows: the watcher looks every couple of seconds.
pub trait Processes: Send + Sync {
    fn pids(&self) -> Result<Vec<u32>, PortError>;
    /// The executable's full path; `None` when it can't be read (a system process).
    fn path(&self, pid: u32) -> Option<String>;
    fn kill(&self, pid: u32) -> Result<(), PortError>;
}

/// The person's proxy settings, which every browser on the PC follows.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ProxyState {
    /// The automatic configuration script's address (PAC), if one is set.
    pub pac: Option<String>,
    /// A proxy server typed by hand is on.
    pub manual: bool,
}

pub trait AutoProxy: Send + Sync {
    fn read(&self) -> Result<ProxyState, PortError>;
    /// Sets the PAC address, or clears it with `None`, leaving the rest of the settings as they are.
    fn set_pac(&self, url: Option<&str>) -> Result<(), PortError>;
}
