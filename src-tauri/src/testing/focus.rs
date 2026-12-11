//! Focus mode's fakes (RF-59): the code tests use them, and so does the app while the test MCP is on, so a test run
//! never closes a real program or changes the PC's proxy (RNF-07).

use std::collections::BTreeMap;
use std::sync::Mutex;

use crate::ports::PortError;
use crate::ports::focus::{AutoProxy, Processes, ProxyState};

/// Processes by pid and path; a killed one is gone.
#[derive(Default)]
pub struct FakeProcesses {
    running: Mutex<BTreeMap<u32, String>>,
    killed: Mutex<Vec<u32>>,
}

impl FakeProcesses {
    pub fn new(running: &[(u32, &str)]) -> Self {
        let running = running.iter().map(|(pid, path)| (*pid, path.to_string()));
        Self {
            running: Mutex::new(running.collect()),
            killed: Mutex::default(),
        }
    }

    pub fn killed(&self) -> Vec<u32> {
        self.killed.lock().unwrap().clone()
    }
}

impl Processes for FakeProcesses {
    fn pids(&self) -> Result<Vec<u32>, PortError> {
        Ok(self.running.lock().unwrap().keys().copied().collect())
    }

    fn path(&self, pid: u32) -> Option<String> {
        self.running.lock().unwrap().get(&pid).cloned()
    }

    fn kill(&self, pid: u32) -> Result<(), PortError> {
        self.running.lock().unwrap().remove(&pid);
        self.killed.lock().unwrap().push(pid);
        Ok(())
    }
}

#[derive(Default)]
pub struct FakeProxy(Mutex<ProxyState>);

impl FakeProxy {
    pub fn with(state: ProxyState) -> Self {
        Self(Mutex::new(state))
    }

    pub fn state(&self) -> ProxyState {
        self.0.lock().unwrap().clone()
    }
}

impl AutoProxy for FakeProxy {
    fn read(&self) -> Result<ProxyState, PortError> {
        Ok(self.state())
    }

    fn set_pac(&self, url: Option<&str>) -> Result<(), PortError> {
        self.0.lock().unwrap().pac = url.map(str::to_string);
        Ok(())
    }
}
