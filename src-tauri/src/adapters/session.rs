//! The single session: one Supabase sign-in whose access token every app accepts (RNF-05), built from
//! `connections.json`.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::Deserialize;
use tauri::{App, AppHandle, Listener, Manager};

use super::claude::ClaudeInterpreter;
use super::mcp::McpServers;
use super::supabase::{SupabaseAuth, SupabaseConfig};
use crate::commands::modules::{MODULES_CHANGED, Registry};
use crate::ports::{PortError, SecretStore};

/// Non-secret addresses: the Supabase project and each module's app.
#[derive(Deserialize)]
struct Connections {
    supabase: SupabaseConfig,
    /// Module → the app's base URL.
    apps: BTreeMap<String, String>,
}

/// Where TimeLog's upload goes and the bearer it takes.
pub struct Ingest {
    pub url: String,
    pub token: String,
}

pub struct Session {
    pub supabase: Arc<SupabaseAuth>,
    pub mcp: Arc<McpServers>,
}

impl Session {
    /// TimeLog's upload (T10): `POST` the uploader's JSON body, answered with `{ written, days }`. Same
    /// errors as the MCPs: on 401, `supabase.refresh(&token)` and retry once; 503 is `Unavailable`.
    pub async fn timelog_ingest(&self) -> Result<Ingest, PortError> {
        Ok(Ingest {
            url: format!("{}/api/ingest", self.mcp.app_url("timelog")?),
            token: self.supabase.access_token().await?,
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
    let connections: Connections = serde_json::from_str(include_str!("../../connections.json"))
        .expect("invalid connections.json");
    let supabase = Arc::new(SupabaseAuth::new(
        connections.supabase,
        secrets.inner().clone(),
    ));
    let mcp = Arc::new(McpServers::new(connections.apps, supabase.clone()));
    app.manage(Session {
        supabase: supabase.clone(),
        mcp: mcp.clone(),
    });

    let mut tokens = supabase.tokens();
    tauri::async_runtime::spawn(async move { supabase.keep_fresh().await });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            feed_claude(&handle);
            tokio::select! {
                changed = tokens.changed() => if changed.is_err() { return },
                () = mcp.declared.notified() => {}
            }
        }
    });
    let handle = app.handle().clone();
    app.listen(MODULES_CHANGED, move |_| feed_claude(&handle));
}

/// Claude answers questions (RF-05) by reading the enabled apps with the current token; signed out, it
/// reads nothing.
fn feed_claude(app: &AppHandle) {
    let (Some(session), Some(claude)) = (
        app.try_state::<Session>(),
        app.try_state::<ClaudeInterpreter>(),
    ) else {
        return;
    };
    let token = session.supabase.tokens().borrow().clone();
    let servers = token.map_or_else(Vec::new, |token| {
        let registry = app.state::<Registry>();
        let registry = registry.read().unwrap();
        session
            .mcp
            .for_claude(&token, |module| registry.enabled_module(module).is_ok())
    });
    claude.set_mcp_servers(servers);
}
