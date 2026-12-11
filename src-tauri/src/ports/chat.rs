use async_trait::async_trait;
use serde_json::Value;

use super::PortError;

/// A conversation turn with Claude (RF-61): the caller keeps the conversation and sends it whole each turn, so it
/// survives the sidecar stopping when idle.
#[async_trait]
pub trait Chat: Send + Sync {
    /// `system` stays the same for a whole conversation; `prompt` carries it so far. Claude may call the read-only
    /// tools of the `reads` modules and nothing else. The reply matches `schema`; its top-level `text` reaches
    /// `piece` as it is written.
    async fn turn(
        &self,
        system: &str,
        prompt: &str,
        schema: &Value,
        reads: &[&str],
        piece: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Value, PortError>;
}
