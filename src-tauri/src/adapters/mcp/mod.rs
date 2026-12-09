//! The apps' MCP servers (streamable HTTP, `rmcp`). Every app accepts the Supabase access token of the
//! single session as `Authorization: Bearer` (shelf S01, RNF-05).

mod client;
mod connector;

use std::collections::BTreeMap;
use std::sync::{Arc, RwLock};

use serde_json::Value;
use tokio::sync::Notify;
use uuid::Uuid;

use client::call_tool;
pub use connector::{McpConnector, McpTools};

use super::claude::McpServer;
use super::supabase::SupabaseAuth;
use crate::ports::PortError;

/// Each app's address and the session that signs its calls.
pub struct McpServers {
    /// Module → the app's base URL; its MCP is at `<base>/mcp`.
    apps: BTreeMap<String, String>,
    auth: Arc<SupabaseAuth>,
    /// Read-only tools each connector declared, which Claude may call to answer questions (RF-05).
    queries: RwLock<BTreeMap<&'static str, &'static [&'static str]>>,
    /// Woken when a connector declares its queries, so Claude gets them without waiting for a new token.
    pub(crate) declared: Notify,
}

impl McpServers {
    pub fn new(apps: BTreeMap<String, String>, auth: Arc<SupabaseAuth>) -> Self {
        Self {
            apps,
            auth,
            queries: RwLock::default(),
            declared: Notify::new(),
        }
    }

    pub fn app_url(&self, module: &str) -> Result<&str, PortError> {
        self.apps
            .get(module)
            .map(String::as_str)
            .ok_or_else(|| PortError::Failed(format!("no app configured for {module}")))
    }

    /// A 401 refreshes the session once and retries; a second 401 is `SignInRequired`.
    pub async fn call(
        &self,
        module: &str,
        tool: &str,
        arguments: Value,
        command_id: Option<Uuid>,
    ) -> Result<Value, PortError> {
        let url = format!("{}/mcp", self.app_url(module)?);
        let token = self.auth.access_token().await?;
        match call_tool(&url, &token, tool, arguments.clone(), command_id).await {
            Err(PortError::SignInRequired(_)) => {
                let token = self.auth.refresh(&token).await?;
                call_tool(&url, &token, tool, arguments, command_id).await
            }
            result => result,
        }
    }

    /// What Claude needs to read from the apps that `enabled` lets through, signed with `token`.
    pub fn for_claude(&self, token: &str, enabled: impl Fn(&str) -> bool) -> Vec<McpServer> {
        let queries = self.queries.read().unwrap();
        self.apps
            .iter()
            .filter(|(module, _)| enabled(module))
            .filter_map(|(module, base)| {
                Some(McpServer {
                    name: module.clone(),
                    url: format!("{base}/mcp"),
                    token: token.to_string(),
                    read_tools: queries
                        .get(module.as_str())?
                        .iter()
                        .map(|t| t.to_string())
                        .collect(),
                })
            })
            .collect()
    }

    fn declare(&self, module: &'static str, queries: &'static [&'static str]) {
        self.queries.write().unwrap().insert(module, queries);
        self.declared.notify_one();
    }
}
