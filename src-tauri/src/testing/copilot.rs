//! The meeting copilot in test mode (RF-44, RNF-07): a fake Claude with canned answers, so a test run never reaches
//! real Claude, and the `meeting_live_line` tool, which puts a line in a recording's live transcript as if Deepgram
//! had heard it, so the test MCP can drive the question alert.

use std::time::Duration;

use async_trait::async_trait;
use serde_json::Value;
use tauri::{AppHandle, Runtime};

use crate::modules::meetings::copilot::board::Speaker;
use crate::modules::meetings::copilot::run;
use crate::modules::meetings::live::TURN_PAUSE_MS;
use crate::ports::PortError;
use crate::ports::assistant::Assistant;

/// A line with this in it is "not a question": the fake answers `SKIP`, so a run can check that nothing chimes.
const SKIP_MARK: &str = "[skip]";
const ANSWER: &[&str] = &["This is ", "the fake ", "copilot's ", "answer."];
/// Between pieces, so the view shows them streaming.
const PIECE_GAP: Duration = Duration::from_millis(150);

pub struct FakeAssistant;

pub static FAKE_ASSISTANT: FakeAssistant = FakeAssistant;

#[async_trait]
impl Assistant for FakeAssistant {
    async fn stream(
        &self,
        prompt: &str,
        chunk: &mut (dyn for<'a> FnMut(&'a str) + Send),
    ) -> Result<String, PortError> {
        if prompt.contains(SKIP_MARK) {
            chunk("SKIP");
            return Ok("SKIP".into());
        }
        for piece in ANSWER {
            tokio::time::sleep(PIECE_GAP).await;
            chunk(piece);
        }
        Ok(ANSWER.concat())
    }

    async fn warm(&self) {}
}

/// `meeting_live_line`: `meeting` is the recording's place in start order (0 the first).
pub fn live_line<R: Runtime>(app: &AppHandle<R>, args: &Value) -> Result<String, PortError> {
    let index = args["meeting"].as_u64().unwrap_or(0) as usize;
    let meeting = *run::live_meetings(app)
        .get(index)
        .ok_or_else(|| PortError::Failed(format!("no meeting recording at {index}")))?;
    let speaker = match args["speaker"].as_str() {
        Some("me") => Speaker::Me,
        _ => Speaker::Others,
    };
    let text = args["text"].as_str().unwrap_or_default();
    // After a pause, so each added line is a turn of its own.
    let at_ms = run::live(app, meeting)
        .and_then(|live| {
            live.lines
                .last()
                .map(|line| line.end_ms + TURN_PAUSE_MS + 1_000)
        })
        .unwrap_or_default();
    run::heard(
        app,
        meeting,
        speaker,
        None,
        text,
        true,
        at_ms,
        at_ms + 1_000,
    );
    Ok(format!("line added to meeting {meeting}"))
}
