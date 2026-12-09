//! The single session: the Supabase sign-in plus each app's MCP bearer, built from `connections.json`.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{App, Manager};

use super::mcp::{McpServers, ServerConfig, ServerStatus};
use super::supabase::{SessionStatus, SupabaseAuth, SupabaseConfig};
use crate::ports::{PortError, SecretStore};

/// Non-secret addresses: the Supabase project and each module's MCP server.
#[derive(Deserialize)]
struct Connections {
    supabase: SupabaseConfig,
    servers: BTreeMap<String, ServerConfig>,
}

#[derive(Serialize)]
pub struct Status {
    pub supabase: SessionStatus,
    pub servers: Vec<ServerStatus>,
}

pub struct Session {
    pub supabase: SupabaseAuth,
    pub mcp: Arc<McpServers>,
}

impl Session {
    /// Signing out of Nexus disconnects every app too.
    pub async fn logout(&self) -> Result<(), PortError> {
        self.supabase.logout().await?;
        self.mcp.forget_all()
    }

    pub fn status(&self) -> Result<Status, PortError> {
        Ok(Status {
            supabase: self.supabase.status()?,
            servers: self.mcp.status()?,
        })
    }
}

/// Needs the `SecretStore` managed as `Arc<dyn SecretStore>`. Until T01 registers its keyring store
/// there is none: no session is managed and the session commands answer `unavailable`.
pub fn setup(app: &App) {
    let Some(secrets) = app.try_state::<Arc<dyn SecretStore>>() else {
        log::warn!("no secret store: sign-in disabled");
        return;
    };
    let secrets = secrets.inner().clone();
    let connections: Connections = serde_json::from_str(include_str!("../../connections.json"))
        .expect("invalid connections.json");
    app.manage(Session {
        supabase: SupabaseAuth::new(connections.supabase, secrets.clone()),
        mcp: Arc::new(McpServers::new(connections.servers, secrets)),
    });
}
