use std::sync::Arc;

use async_trait::async_trait;
use serde_json::Value;

use super::{McpServers, call_tool};
use crate::core::command::Command;
use crate::ports::{ModuleConnector, PortError};

/// What each module declares (in `modules/<app>/`) to reach its app over MCP.
pub struct McpTools {
    /// Action → the tool that applies it. The payload, already validated by the action's schema, goes as
    /// the tool's arguments, so the schema mirrors the tool's input.
    pub actions: &'static [(&'static str, &'static str)],
    /// Read-only tools Claude may call to answer questions (RF-05) and the card's option lists (RF-03);
    /// nothing else is reachable by `query`.
    pub queries: &'static [&'static str],
}

pub struct McpConnector {
    module: &'static str,
    tools: McpTools,
    servers: Arc<McpServers>,
}

impl McpConnector {
    pub fn new(module: &'static str, tools: McpTools, servers: Arc<McpServers>) -> Self {
        Self {
            module,
            tools,
            servers,
        }
    }
}

#[async_trait]
impl ModuleConnector for McpConnector {
    fn module(&self) -> &'static str {
        self.module
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        let (_, tool) = self
            .tools
            .actions
            .iter()
            .find(|(action, _)| *action == command.action)
            .ok_or_else(|| {
                PortError::Failed(format!("no tool for {}.{}", self.module, command.action))
            })?;
        let endpoint = self.servers.endpoint(self.module)?;
        call_tool(&endpoint, tool, command.payload.clone(), Some(command.id)).await
    }

    async fn query(&self, tool: &str, arguments: Value) -> Result<Value, PortError> {
        if !self.tools.queries.contains(&tool) {
            return Err(PortError::Failed(format!(
                "{}.{tool} is not read-only",
                self.module
            )));
        }
        call_tool(&self.servers.endpoint(self.module)?, tool, arguments, None).await
    }
}
