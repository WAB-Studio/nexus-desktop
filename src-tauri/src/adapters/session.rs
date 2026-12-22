//! The single session: one Supabase sign-in whose access token every app accepts (RNF-05), built from
//! `connections.json`.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::Deserialize;
use tauri::{App, AppHandle, Listener, Manager};

use super::claude::ClaudeInterpreter;
use super::mcp::McpServers;
use super::mcp::pc::PcServer;
use super::mcp::reads::Reads;
use super::mcp::screen::ScreenServer;
use super::supabase::{SupabaseAuth, SupabaseConfig};
use crate::commands::modules::{MODULES_CHANGED, Registry};
use crate::core::reminders::Reminders;
use crate::modules::reminders::mcp::ReminderTools;
use crate::modules::studyaid;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, SecretStore};
use crate::screen::HeldScreen;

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
            token: self.mcp.token().await?,
        })
    }
}

/// Needs the `SecretStore` and the meetings' store already managed (`adapters::keyring::setup`, meetings' runtime).
pub fn setup(app: &App) {
    let secrets = app.state::<Arc<dyn SecretStore>>();
    let mut connections: Connections = serde_json::from_str(include_str!("../../connections.json"))
        .expect("invalid connections.json");
    if let Some(url) = studyaid_url() {
        connections.apps.insert(studyaid::ID.into(), url);
    }
    let supabase = Arc::new(SupabaseAuth::new(
        connections.supabase,
        secrets.inner().clone(),
    ));
    let mcp = Arc::new(McpServers::new(connections.apps, supabase.clone()));
    app.manage(Session {
        supabase: supabase.clone(),
        mcp: mcp.clone(),
    });
    let meetings = app
        .try_state::<Arc<dyn MeetingStore>>()
        .map(|s| s.inner().clone());
    let held = app.state::<Arc<HeldScreen>>().inner().clone();
    let handle = app.handle().clone();
    let screen = ScreenServer {
        held,
        on_shared: Arc::new(move |png| crate::screen::shown(&handle, png)),
    };
    // RF-62: the bar's questions list the reminders.
    let reminders = app
        .try_state::<Arc<Reminders>>()
        .map(|r| ReminderTools::read_only(r.inner().clone()));
    // RF-71 to RF-73: the PC (its fake while the test MCP is on) and Nexus's own views.
    app.manage(crate::nexus_views::FirstPage::default());
    let (handle, views) = (app.handle().clone(), app.handle().clone());
    let pc = PcServer {
        computer: Arc::new(move || crate::modules::pc::connector::computer(&handle)),
        navigate: Arc::new(move |view: &str, note: Option<&str>| {
            crate::nexus_views::open(&views, view, note)
        }),
    };
    match Reads::new(mcp.clone(), meetings, screen, reminders, Some(pc)) {
        Ok((reads, listener)) => {
            app.manage(reads.clone());
            tauri::async_runtime::spawn(async move {
                if let Err(e) = reads.serve(listener).await {
                    log::warn!("Claude can't read the apps: {e}");
                }
            });
        }
        Err(e) => log::warn!("Claude can't read the apps: {e}"),
    }

    tauri::async_runtime::spawn(async move { supabase.keep_fresh().await });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            feed_claude(&handle);
            studyaid::runtime::follow(&handle);
            mcp.declared.notified().await;
        }
    });
    let handle = app.handle().clone();
    app.listen(MODULES_CHANGED, move |_| feed_claude(&handle));
}

/// studyAid's server, which is not in the repo: it comes with the build, and a debug build takes another at run time.
/// Only https in a release: the token goes with every request.
fn studyaid_url() -> Option<String> {
    let given = cfg!(debug_assertions)
        .then(|| std::env::var("NEXUS_STUDYAID_URL").ok())
        .flatten();
    let url = given.or_else(|| option_env!("NEXUS_STUDYAID_URL").map(Into::into))?;
    // A build without it leaves the module without a server.
    (url.starts_with("https://") || (cfg!(debug_assertions) && !url.is_empty())).then_some(url)
}

/// Claude answers questions (RF-05) by reading the enabled modules through `Reads`, may look at the screen
/// (RF-57) and acts on the PC and Nexus (RF-71 to RF-73). Called again when Settings' screenshot switch changes.
pub fn feed_claude(app: &AppHandle) {
    let (Some(reads), Some(claude)) = (
        app.try_state::<Arc<Reads>>(),
        app.try_state::<ClaudeInterpreter>(),
    ) else {
        return;
    };
    let registry = app.state::<Registry>();
    let registry = registry.read().unwrap();
    let servers = reads.for_claude(
        |module| registry.enabled_module(module).is_ok(),
        crate::screen::enabled(app),
    );
    let names: Vec<_> = servers.iter().map(|s| s.name.as_str()).collect();
    log::info!("Claude's read servers: [{}]", names.join(", "));
    claude.set_mcp_servers(servers);
}
