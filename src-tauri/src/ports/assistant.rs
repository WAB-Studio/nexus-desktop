use async_trait::async_trait;

use super::PortError;

/// Claude answering in plain text as it writes, for the meeting copilot (RF-44): the first words must show in
/// about a second, so it streams instead of waiting for the whole answer.
#[async_trait]
pub trait Assistant: Send + Sync {
    /// `chunk` sees each piece of the answer as it comes; the whole answer at the end.
    async fn stream(
        &self,
        prompt: &str,
        chunk: &mut (dyn FnMut(&str) + Send),
    ) -> Result<String, PortError>;

    /// Starts Claude ahead of the first question, so it doesn't pay the start-up then.
    async fn warm(&self);
}
