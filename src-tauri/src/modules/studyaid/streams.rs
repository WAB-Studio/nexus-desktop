//! What the page follows as the server says it: a test run, a command in the console. Each is kept by the id the page
//! gave it, since a page that is gone (closed, loaded again) says nothing to the core.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use serde_json::{Value, json};
use tauri::ipc::Channel;
use tokio::sync::oneshot;
use tokio::time::{Instant, sleep_until};
use uuid::Uuid;

use crate::adapters::studyaid::events::Event;
use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError};

/// What a program prints arrives in many small pieces, each a script run in the page: those this close go together.
const TOGETHER: Duration = Duration::from_millis(50);
const OUTPUT: &str = "output";

/// To the page. Nothing comes after `End` or `Failed`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StreamEvent {
    Event { event: String, data: Value },
    End,
    Failed(StudyAidError),
}

/// Stopping one is dropping its sender.
#[derive(Default)]
pub struct Streams(Mutex<HashMap<Uuid, oneshot::Sender<()>>>);

impl Streams {
    /// Answers once the server took the request, or with its refusal; its events go to `page`.
    pub async fn open(
        self: &Arc<Self>,
        backend: &Backend,
        id: Uuid,
        request: &ApiRequest,
        page: Channel<StreamEvent>,
    ) -> Result<(), StudyAidError> {
        let (stop, mut stopped) = oneshot::channel();
        self.0.lock().unwrap().insert(id, stop);
        let mut events = tokio::select! {
            events = backend.events(request) => events.inspect_err(|_| self.stop(id))?,
            _ = &mut stopped => {
                say(&page, StreamEvent::End);
                return Ok(());
            }
        };
        let streams = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut output = String::new();
            let mut due = Instant::now();
            let last = loop {
                let said = tokio::select! {
                    said = events.next() => said,
                    () = sleep_until(due), if !output.is_empty() => {
                        flush(&page, &mut output);
                        continue;
                    }
                    _ = &mut stopped => Ok(None),
                };
                match said {
                    Ok(Some(Event { event, data })) => match data["text"].as_str() {
                        Some(text) if event == OUTPUT => {
                            if output.is_empty() {
                                due = Instant::now() + TOGETHER;
                            }
                            output.push_str(text);
                        }
                        _ => {
                            flush(&page, &mut output);
                            say(&page, StreamEvent::Event { event, data });
                        }
                    },
                    Ok(None) => break StreamEvent::End,
                    Err(e) => break StreamEvent::Failed(e),
                }
            };
            flush(&page, &mut output);
            say(&page, last);
            streams.stop(id);
        });
        Ok(())
    }

    pub fn stop(&self, id: Uuid) {
        self.0.lock().unwrap().remove(&id);
    }

    pub fn stop_all(&self) {
        self.0.lock().unwrap().clear();
    }
}

fn flush(page: &Channel<StreamEvent>, output: &mut String) {
    if !output.is_empty() {
        let data = json!({ "text": std::mem::take(output) });
        let event = OUTPUT.into();
        say(page, StreamEvent::Event { event, data });
    }
}

fn say(page: &Channel<StreamEvent>, event: StreamEvent) {
    // A page that is gone: its stream is stopped by whoever saw it go.
    let _ = page.send(event);
}
