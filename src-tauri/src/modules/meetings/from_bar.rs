//! RF-72: a recording started or stopped from the bar, once the person pressed Enter on its card (RF-27: never
//! without a click). It records all the PC's audio and the microphone last chosen, as the Meetings view's Start.

use async_trait::async_trait;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::defaults;
use super::runtime::{self, MeetingsState, Root, lock};
use super::sources::Others;
use super::{ID, START, STOP};
use crate::core::command::Command;
use crate::ports::{ModuleConnector, PortError};

pub struct MeetingsConnector(pub AppHandle);

#[async_trait]
impl ModuleConnector for MeetingsConnector {
    fn module(&self) -> &'static str {
        ID
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        let app = &self.0;
        match command.action.as_str() {
            START => {
                // RF-64: nothing records before the privacy policy is accepted.
                if !crate::settings::consented(app) {
                    return Err(PortError::Failed("privacy policy not accepted".into()));
                }
                let mic = defaults::load(&app.state::<Root>().0).mic();
                let id = lock(&app.state::<MeetingsState>())
                    .start(Others::All, mic)
                    .map_err(|e| PortError::Failed(e.to_string()))?;
                runtime::log_refresh(app);
                Ok(json!({ "id": id }))
            }
            STOP => {
                if lock(&app.state::<MeetingsState>()).recording().is_empty() {
                    return Err(PortError::Refused {
                        code: "meetings.fromBar.notRecording",
                        detail: String::new(),
                    });
                }
                runtime::stop_recordings(app);
                Ok(json!({}))
            }
            action => Err(PortError::Failed(format!("{ID} has no action {action}"))),
        }
    }
}
