//! The meeting copilot on Claude (RF-44): Haiku, streamed, in its own sidecar process that keeps a warm Claude Code
//! ready (the sidecar's spare), so a question's first words show in about a second.

use std::sync::atomic::Ordering;
use std::time::Duration;

use async_trait::async_trait;

use super::protocol::{Copilot, CopilotRequest, Outcome};
use super::{ClaudeInterpreter, process};
use crate::ports::PortError;
use crate::ports::assistant::Assistant;

/// The fastest model; a suggested answer is short and only needs the transcript.
pub const COPILOT_MODEL: &str = "claude-haiku-5-5";
/// A short answer; past this it is no use in the conversation anyway.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(30);

impl ClaudeInterpreter {
    async fn copilot(
        &self,
        copilot: Copilot<'_>,
        chunk: &mut (dyn FnMut(&str) + Send),
    ) -> Result<Outcome, PortError> {
        if !self.reachable.load(Ordering::Relaxed) {
            return Err(PortError::Unavailable(
                "Claude is unreachable (test scenario)".into(),
            ));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let request = CopilotRequest {
            id,
            model: COPILOT_MODEL,
            copilot,
        };
        let (node, script) = (&self.node, &self.script);
        process::ask(
            &self.copilot,
            node,
            script,
            id,
            &request,
            ANSWER_TIMEOUT,
            chunk,
        )
        .await
    }
}

#[async_trait]
impl Assistant for ClaudeInterpreter {
    async fn stream(
        &self,
        prompt: &str,
        chunk: &mut (dyn for<'a> FnMut(&'a str) + Send),
    ) -> Result<String, PortError> {
        let output = self
            .copilot(Copilot::Ask { prompt }, chunk)
            .await?
            .into_output()?;
        Ok(output.as_str().unwrap_or_default().to_string())
    }

    async fn warm(&self) {
        if let Err(e) = self.copilot(Copilot::Warm, &mut |_| {}).await {
            log::info!("copilot: Claude not warmed: {e}");
        }
    }
}
