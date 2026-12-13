//! RF-71, RF-73: a confirmed PC card is done here, on this PC. Typing hides the bar first, so the window the person
//! was in comes back in front and gets the text; a typing that fails shows the bar again with why.

use std::sync::{Arc, LazyLock};

use async_trait::async_trait;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::{CLOSE_WINDOW, ID, LOCK, SLEEP, TYPE_TEXT};
use crate::adapters::windows::pc::WindowsComputer;
use crate::bar;
use crate::core::command::Command;
use crate::ports::pc::{Computer, WindowAction};
use crate::ports::{ModuleConnector, PortError};
use crate::testing::TestMcp;
use crate::testing::pc::FakeComputer;

/// While the test MCP is on, nothing real is opened, closed, typed or put to sleep (RNF-07).
static FAKE: LazyLock<Arc<FakeComputer>> = LazyLock::new(Arc::default);

/// The PC, or its fake while the test MCP drives the app.
pub fn computer(app: &AppHandle) -> Arc<dyn Computer> {
    match app
        .try_state::<TestMcp>()
        .is_some_and(|test| test.testing())
    {
        true => FAKE.clone() as Arc<dyn Computer>,
        false => Arc::new(WindowsComputer),
    }
}

pub struct PcConnector(pub AppHandle);

#[async_trait]
impl ModuleConnector for PcConnector {
    fn module(&self) -> &'static str {
        ID
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        let computer = computer(&self.0);
        let action = command.action.clone();
        let payload = command.payload.clone();
        let typing = action == TYPE_TEXT;
        if typing && let Some(bar) = self.0.get_webview_window(bar::LABEL) {
            let _ = bar.hide();
        }
        let done = tauri::async_runtime::spawn_blocking(move || {
            let text = |name: &str| payload[name].as_str().map(str::to_string);
            match action.as_str() {
                CLOSE_WINDOW => computer
                    .window(WindowAction::Close, text("window").as_deref())
                    .map(|_| ()),
                LOCK => computer.lock(),
                SLEEP => computer.sleep(),
                TYPE_TEXT => computer.type_text(&text("text").unwrap_or_default()),
                action => Err(PortError::Failed(format!("{ID} has no action {action}"))),
            }
        })
        .await
        .map_err(|e| PortError::Failed(e.to_string()))?;
        // Names only, never the text or the window's title (RNF-11).
        match &done {
            Ok(()) => log::info!("pc.{}: done", command.action),
            Err(e) => {
                log::warn!("pc.{}: {}", command.action, e.summary());
                if typing {
                    bar::show_inactive(&self.0);
                }
            }
        }
        done.map(|()| json!({}))
    }
}
