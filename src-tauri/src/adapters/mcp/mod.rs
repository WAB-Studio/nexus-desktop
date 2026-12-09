//! The apps' MCP servers (streamable HTTP, `rmcp`). Each app hands out its own long-lived bearer
//! (HomeFund `whk_`, Nodex key, TimeLog `tl_`), never a Supabase JWT: it is obtained once, by MCP OAuth
//! or pasted, and kept only in the `SecretStore` (RNF-05).

mod client;
mod connector;
mod oauth;

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};

pub use client::call_tool;
pub use connector::{McpConnector, McpTools};

use crate::ports::{PortError, SecretStore};

/// How the app's server hands out its bearer.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Auth {
    /// MCP OAuth: discovery, dynamic client registration and PKCE in the browser.
    Oauth,
    /// A key the person creates in the app and pastes into Nexus.
    Key,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ServerConfig {
    pub url: String,
    pub auth: Auth,
}

/// What the Claude sidecar (T03) needs to talk to an app's MCP directly.
#[derive(Debug, Clone, PartialEq)]
pub struct Endpoint {
    pub url: String,
    pub bearer: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatus {
    pub module: String,
    pub auth: Auth,
    pub connected: bool,
}

/// The configured servers and their bearers.
pub struct McpServers {
    servers: BTreeMap<String, ServerConfig>,
    secrets: Arc<dyn SecretStore>,
}

impl McpServers {
    pub fn new(servers: BTreeMap<String, ServerConfig>, secrets: Arc<dyn SecretStore>) -> Self {
        Self { servers, secrets }
    }

    /// Without a bearer the call can't go out yet: it waits in the queue until the app is connected.
    pub fn endpoint(&self, module: &str) -> Result<Endpoint, PortError> {
        let url = self.server(module)?.url.clone();
        let bearer = self
            .secrets
            .get(&secret_key(module))?
            .ok_or_else(|| PortError::Unavailable(format!("{module} is not connected")))?;
        Ok(Endpoint { url, bearer })
    }

    /// Runs MCP OAuth for a server that offers it; `open` shows the sign-in page in the browser.
    pub async fn connect(&self, module: &str, open: impl FnOnce(&str)) -> Result<(), PortError> {
        let server = self.server(module)?;
        if server.auth != Auth::Oauth {
            return Err(PortError::Failed(format!("{module} has no OAuth")));
        }
        let bearer = oauth::authorize(&server.url, open).await?;
        self.secrets.set(&secret_key(module), &bearer)
    }

    pub fn set_key(&self, module: &str, key: &str) -> Result<(), PortError> {
        self.server(module)?;
        self.secrets.set(&secret_key(module), key)
    }

    pub fn forget_all(&self) -> Result<(), PortError> {
        self.servers
            .keys()
            .try_for_each(|module| self.secrets.delete(&secret_key(module)))
    }

    pub fn status(&self) -> Result<Vec<ServerStatus>, PortError> {
        self.servers
            .iter()
            .map(|(module, server)| {
                Ok(ServerStatus {
                    module: module.clone(),
                    auth: server.auth,
                    connected: self.secrets.get(&secret_key(module))?.is_some(),
                })
            })
            .collect()
    }

    fn server(&self, module: &str) -> Result<&ServerConfig, PortError> {
        self.servers
            .get(module)
            .ok_or_else(|| PortError::Failed(format!("no MCP server configured for {module}")))
    }
}

fn secret_key(module: &str) -> String {
    format!("mcp.{module}")
}
