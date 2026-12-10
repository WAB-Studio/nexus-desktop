//! `Interpreter` on Claude: a Node sidecar (`sidecar/claude/`) with the Agent SDK and the PC's
//! Claude Code session. Node ships in the installer as `nexus-node` and the sidecar as a resource.

mod process;
mod protocol;

use std::path::PathBuf;
use std::sync::RwLock;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use async_trait::async_trait;
use tauri::path::BaseDirectory;
use tauri::{App, Manager, Runtime};

pub use protocol::McpServer;

use crate::core::command::Draft;
use crate::core::module::ModuleSpec;
use crate::ports::{Interpretation, Interpreter, PortError};

/// The fastest current model; the eval (T20) picks the final one and Settings (RF-40) changes it.
pub const DEFAULT_MODEL: &str = "claude-haiku-5-5";
/// The models Settings offers, fastest first.
pub const MODELS: &[&str] = &["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"];

pub struct ClaudeInterpreter {
    node: PathBuf,
    script: PathBuf,
    model: RwLock<String>,
    mcp_servers: RwLock<Vec<McpServer>>,
    sidecar: process::Slot,
    next_id: AtomicU64,
    /// Off only in the test MCP's `offline` and `no_claude_session` scenarios (RNF-07).
    reachable: AtomicBool,
}

impl ClaudeInterpreter {
    /// The apps' MCP servers Claude reads from to answer questions (RF-05), set by the connectors.
    pub fn set_mcp_servers(&self, servers: Vec<McpServer>) {
        *self.mcp_servers.write().unwrap() = servers;
    }

    /// Takes effect with the next phrase.
    pub fn set_model(&self, model: &str) {
        *self.model.write().unwrap() = model.into();
    }

    pub fn set_reachable(&self, reachable: bool) {
        self.reachable.store(reachable, Ordering::Relaxed);
    }
}

#[async_trait]
impl Interpreter for ClaudeInterpreter {
    async fn interpret(
        &self,
        text: &str,
        current: Option<&Draft>,
        modules: &[ModuleSpec],
    ) -> Result<Interpretation, PortError> {
        if !self.reachable.load(Ordering::Relaxed) {
            return Err(PortError::Unavailable(
                "Claude is unreachable (test scenario)".into(),
            ));
        }
        let mcp_servers = self.mcp_servers.read().unwrap().clone();
        let model = self.model.read().unwrap().clone();
        let request = protocol::Request {
            id: self.next_id.fetch_add(1, Ordering::Relaxed),
            text,
            model: &model,
            modules: modules.iter().map(Into::into).collect(),
            current,
            mcp_servers: &mcp_servers,
        };
        process::ask(&self.sidecar, &self.node, &self.script, &request).await
    }
}

/// Registers the interpreter with the model from Settings; the sidecar itself starts with the first phrase.
pub fn setup<R: Runtime>(app: &App<R>, model: Option<String>) -> tauri::Result<()> {
    // Tauri puts `externalBin` binaries next to the app's executable, without the target triple.
    let exe = std::env::current_exe()?;
    let node = exe.with_file_name("nexus-node.exe");
    let script = app.path().resolve("sidecar.mjs", BaseDirectory::Resource)?;
    app.manage(ClaudeInterpreter {
        node,
        script,
        model: RwLock::new(model.unwrap_or_else(|| DEFAULT_MODEL.into())),
        mcp_servers: RwLock::default(),
        sidecar: process::Slot::default(),
        next_id: AtomicU64::default(),
        reachable: AtomicBool::new(true),
    });
    Ok(())
}
