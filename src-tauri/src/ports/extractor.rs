use async_trait::async_trait;
use serde_json::Value;

use super::PortError;

/// Claude reading a text and answering in a fixed shape: meeting summaries and who spoke where (RF-29, RF-32).
#[async_trait]
pub trait Extractor: Send + Sync {
    /// `schema`: the JSON Schema the answer must match.
    async fn extract(
        &self,
        instructions: &str,
        text: &str,
        schema: &Value,
    ) -> Result<Value, PortError>;
}
