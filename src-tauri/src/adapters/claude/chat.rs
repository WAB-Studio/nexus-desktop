//! A conversation turn (RF-61) in its own sidecar process, so a long review never holds the bar up.

use std::sync::atomic::Ordering;
use std::time::Duration;

use async_trait::async_trait;
use serde_json::Value;

use super::protocol::{Chat as ChatBody, ChatRequest};
use super::{ClaudeInterpreter, process};
use crate::ports::PortError;
use crate::ports::chat::Chat;

/// A turn may look many deliveries up in the apps before it answers.
const TURN_TIMEOUT: Duration = Duration::from_secs(5 * 60);

#[async_trait]
impl Chat for ClaudeInterpreter {
    async fn turn(
        &self,
        system: &str,
        prompt: &str,
        schema: &Value,
        reads: &[&str],
        piece: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Value, PortError> {
        if !self.reachable.load(Ordering::Relaxed) {
            return Err(PortError::Unavailable(
                "Claude is unreachable (test scenario)".into(),
            ));
        }
        // Only Nexus's read server for those modules: a write tool is never offered (RF-05).
        let mcp_servers: Vec<_> = self
            .mcp_servers
            .read()
            .unwrap()
            .iter()
            .filter(|server| reads.contains(&server.name.as_str()))
            .cloned()
            .collect();
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let model = self.model.read().unwrap().clone();
        let request = ChatRequest {
            id,
            model: &model,
            chat: ChatBody {
                system,
                prompt,
                schema,
                mcp_servers: &mcp_servers,
            },
        };
        let mut forward = |text: &str| piece(text);
        let (node, script) = (&self.node, &self.script);
        process::ask(
            &self.chat,
            node,
            script,
            id,
            &request,
            TURN_TIMEOUT,
            &mut forward,
        )
        .await?
        .into_output()
    }
}
