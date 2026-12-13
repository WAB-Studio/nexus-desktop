//! The apps' MCP servers (streamable HTTP, `rmcp`). Every app accepts the Supabase access token of the
//! single session as `Authorization: Bearer` (shelf S01, RNF-05).

mod client;
mod connector;
pub mod local;
pub mod pc;
pub mod reads;
pub mod screen;

use std::collections::BTreeMap;
use std::sync::{Arc, RwLock};
use std::time::Instant;

use serde_json::Value;
use tokio::sync::Notify;
use uuid::Uuid;

use client::{call_tool, list_tools};
pub use connector::{McpConnector, McpTools};
use rmcp::model::Tool;

use super::supabase::SupabaseAuth;
use crate::ports::PortError;

/// What the fake servers accept instead of the session's token.
pub(crate) const FAKE_TOKEN: &str = "nexus-test";

/// Each app's address and the session that signs its calls.
pub struct McpServers {
    /// Module → the app's base URL; its MCP is at `<base>/mcp`.
    apps: BTreeMap<String, String>,
    auth: Arc<SupabaseAuth>,
    /// Test mode (RNF-07): every app is `<fakes>/<module>`, never the real one, signed with `FAKE_TOKEN`.
    fakes: RwLock<Option<String>>,
    /// Read-only tools each connector declared, which Claude may call to answer questions (RF-05).
    queries: RwLock<BTreeMap<&'static str, &'static [&'static str]>>,
    /// Woken when a connector declares its queries or test mode switches the apps, so Claude gets them.
    pub(crate) declared: Notify,
}

impl McpServers {
    pub fn new(apps: BTreeMap<String, String>, auth: Arc<SupabaseAuth>) -> Self {
        Self {
            apps,
            auth,
            fakes: RwLock::default(),
            queries: RwLock::default(),
            declared: Notify::new(),
        }
    }

    pub fn app_url(&self, module: &str) -> Result<String, PortError> {
        if let Some(fakes) = &*self.fakes.read().unwrap() {
            return Ok(format!("{fakes}/{module}"));
        }
        self.apps
            .get(module)
            .cloned()
            .ok_or_else(|| PortError::Failed(format!("no app configured for {module}")))
    }

    /// The bearer the apps take: the session's access token, or the fakes' in test mode.
    pub async fn token(&self) -> Result<String, PortError> {
        if self.fakes.read().unwrap().is_some() {
            return Ok(FAKE_TOKEN.into());
        }
        self.auth.access_token().await
    }

    /// Test mode: the key the fakes take for any service, so it can be tested without a real one.
    pub fn fake_key(&self) -> Option<String> {
        self.fakes
            .read()
            .unwrap()
            .as_ref()
            .map(|_| FAKE_TOKEN.into())
    }

    /// Test mode: `Some(base)` points every app to the fake servers there; `None` back to the real ones.
    pub fn use_fakes(&self, base: Option<String>) {
        *self.fakes.write().unwrap() = base;
        self.declared.notify_one();
    }

    /// Module → the URL it points to now, for the test MCP's `read_state`.
    pub fn targets(&self) -> BTreeMap<String, String> {
        let modules = self.apps.keys();
        modules
            .filter_map(|m| Some((m.clone(), self.app_url(m).ok()?)))
            .collect()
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
        let token = self.token().await?;
        let started = Instant::now();
        let result = match call_tool(&url, &token, tool, arguments.clone(), command_id).await {
            Err(PortError::SignInRequired(_)) if token != FAKE_TOKEN => {
                log::info!("{module}.{tool}: session refreshed after a 401");
                let token = self.auth.refresh(&token).await?;
                call_tool(&url, &token, tool, arguments, command_id).await
            }
            result => result,
        };
        // RF-67: every call to an app, by its tool and command id; never its arguments or answer.
        let ms = started.elapsed().as_millis();
        let id = command_id
            .map(|id| format!(" command {id}"))
            .unwrap_or_default();
        match &result {
            Ok(_) => log::info!("{module}.{tool}{id} answered in {ms} ms"),
            Err(e) => log::warn!("{module}.{tool}{id} failed in {ms} ms: {}", e.summary()),
        }
        result
    }

    /// The app's tools as its `tools/list` gives them, read-only flags included (RF-05).
    pub async fn tools(&self, module: &str) -> Result<Vec<Tool>, PortError> {
        let url = format!("{}/mcp", self.app_url(module)?);
        let token = self.token().await?;
        match list_tools(&url, &token).await {
            Err(PortError::SignInRequired(_)) if token != FAKE_TOKEN => {
                list_tools(&url, &self.auth.refresh(&token).await?).await
            }
            result => result,
        }
    }

    /// The read-only tools `module`'s connector declared for questions and the card's lists (RF-03, RF-05).
    pub fn queries(&self, module: &str) -> &'static [&'static str] {
        let queries = self.queries.read().unwrap();
        queries.get(module).copied().unwrap_or_default()
    }

    fn declare(&self, module: &'static str, queries: &'static [&'static str]) {
        self.queries.write().unwrap().insert(module, queries);
        self.declared.notify_one();
    }
}
