//! The PC's fake (RF-71, RF-73): the code tests use it, and so does the app while the test MCP is on, so a test run
//! never opens, closes, types into or puts the real PC to sleep (RNF-07). It names what it did, in order.

use std::sync::Mutex;

use crate::modules::pc::names::matching;
use crate::ports::PortError;
use crate::ports::pc::{Computer, MediaKey, Opened, WindowAction};

/// What the fake Start menu holds.
const APPS: &[&str] = &[
    "Spotify",
    "Discord",
    "Steam",
    "Visual Studio Code",
    "Visual Studio 2022",
];

#[derive(Default)]
pub struct FakeComputer {
    done: Mutex<Vec<String>>,
    clipboard: Mutex<String>,
}

impl FakeComputer {
    pub fn done(&self) -> Vec<String> {
        self.done.lock().unwrap().clone()
    }

    fn did(&self, what: String) -> Result<(), PortError> {
        self.done.lock().unwrap().push(what);
        Ok(())
    }
}

impl Computer for FakeComputer {
    fn open(&self, name: &str) -> Result<Opened, PortError> {
        Ok(match matching(name, APPS.iter().copied()).as_slice() {
            [] => Opened::NotFound,
            [app] => {
                self.did(format!("open {app}"))?;
                Opened::Opened(app.to_string())
            }
            many => Opened::Candidates(many.iter().map(|s| s.to_string()).collect()),
        })
    }

    fn window(&self, action: WindowAction, target: Option<&str>) -> Result<String, PortError> {
        let title = target.unwrap_or("before the bar").to_string();
        self.did(format!("window {action:?} {title}"))?;
        Ok(title)
    }

    fn media(&self, key: MediaKey) -> Result<(), PortError> {
        self.did(format!("media {key:?}"))
    }

    fn set_volume(&self, percent: u8) -> Result<(), PortError> {
        self.did(format!("volume {percent}"))
    }

    fn mute_microphone(&self, muted: bool) -> Result<(), PortError> {
        self.did(format!("microphone muted {muted}"))
    }

    fn clipboard(&self) -> Result<String, PortError> {
        Ok(self.clipboard.lock().unwrap().clone())
    }

    fn set_clipboard(&self, text: &str) -> Result<(), PortError> {
        *self.clipboard.lock().unwrap() = text.to_string();
        Ok(())
    }

    fn type_text(&self, text: &str) -> Result<(), PortError> {
        self.did(format!("type {text}"))
    }

    fn lock(&self) -> Result<(), PortError> {
        self.did("lock".into())
    }

    fn sleep(&self) -> Result<(), PortError> {
        self.did("sleep".into())
    }
}
