//! The events studyAid's server sends as an answer (Server-Sent Events).

use std::pin::Pin;
use std::time::Duration;

use futures_util::{Stream, StreamExt};
use reqwest::Response;
use serde_json::Value;
use sse_stream::{Sse, SseStream};

use super::StudyAidError;

/// The server says `ping` every 15 s: past this the connection is dead though no error came (the PC slept, the
/// network changed).
pub(super) const SILENCE: Duration = Duration::from_secs(60);
const PING: &str = "ping";

#[derive(Debug, Clone, PartialEq)]
pub struct Event {
    pub event: String,
    pub data: Value,
}

pub struct Events(Pin<Box<dyn Stream<Item = Result<Sse, sse_stream::Error>> + Send>>);

impl Events {
    pub(super) fn of(response: Response) -> Self {
        Self(Box::pin(SseStream::from_bytes_stream(
            response.bytes_stream(),
        )))
    }

    /// The next one but the pings; `None` when the server ended them. Dropping it halfway loses nothing.
    pub async fn next(&mut self) -> Result<Option<Event>, StudyAidError> {
        loop {
            let said = tokio::time::timeout(SILENCE, self.0.next()).await;
            let said = match said.map_err(|_| StudyAidError::Unreachable)? {
                None => return Ok(None),
                Some(said) => said.map_err(|_| StudyAidError::Unreachable)?,
            };
            let (Some(event), Some(data)) = (said.event, said.data) else {
                continue;
            };
            if event != PING {
                let data = serde_json::from_str(&data).unwrap_or(Value::String(data));
                return Ok(Some(Event { event, data }));
            }
        }
    }
}
