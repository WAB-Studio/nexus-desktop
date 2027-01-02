//! `Interpreter` on Claude: a Node sidecar (`sidecar/claude/`) with the Agent SDK and the PC's
//! Claude Code session. Node ships in the installer as `nexus-node` and the sidecar as a resource.

mod chat;
pub mod code;
mod copilot;
mod process;
mod protocol;
pub mod runner;
pub mod stderr;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use async_trait::async_trait;
use serde_json::Value;
use tauri::path::BaseDirectory;
use tauri::{App, Emitter, Manager, Runtime};
use tokio::sync::Notify;

pub use protocol::{McpServer, Step};

use crate::adapters::mcp::pc::NAME as PC;
use crate::adapters::mcp::screen::NAME as SCREEN;
use crate::core::command::Draft;
use crate::core::module::ModuleSpec;
use crate::ports::extractor::Extractor;
use crate::ports::{Image, Interpretation, Interpreter, PortError};

/// The default model, whichever Opus Claude Code means by it (see eval/results.md); Settings › Claude (RF-40) changes it.
pub const DEFAULT_MODEL: &str = "opus";
/// Meetings are summarized in the background, so quality beats speed (RF-29, RF-32); Meetings settings › Summaries changes it.
pub const EXTRACT_MODEL: &str = "opus";
/// A question can take several lookups in the apps; past this, Claude is treated as unavailable.
const REPLY_TIMEOUT: Duration = Duration::from_secs(90);
/// RF-49: a phrase with a long pasted text (up to 100,000 characters) takes a while to read and answer.
const PASTED_TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// A long meeting's transcript takes a while to read.
const EXTRACT_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// RF-74: to the bar and the main window (Home's ask field), each tool Claude calls for a phrase, `Step`.
pub const STEP: &str = "claude-step";

pub struct ClaudeInterpreter {
    node: PathBuf,
    script: PathBuf,
    model: RwLock<String>,
    /// Model and effort of the meetings' summaries (Meetings settings › Summaries).
    extract: RwLock<(String, &'static str)>,
    mcp_servers: RwLock<Vec<McpServer>>,
    sidecar: process::Slot,
    /// A second process for background work, so the bar never waits behind a meeting summary.
    extractor: process::Slot,
    /// A third for the meeting copilot (RF-44), which can't wait behind either.
    copilot: process::Slot,
    /// A fourth for conversations (RF-61), whose turns can take minutes.
    chat: process::Slot,
    /// A fifth for Claude Code itself (RF-40), whose update can take minutes.
    code: process::Slot,
    next_id: AtomicU64,
    /// Esc in the bar stops the phrase being answered (RF-05).
    cancel: Notify,
    /// Off only in the test MCP's `offline` and `no_claude_session` scenarios (RNF-07).
    reachable: Arc<AtomicBool>,
    /// The `offline` scenario: the PC itself is online, so the bar can't tell from `navigator.onLine`.
    offline: AtomicBool,
    /// RF-74: where a phrase's steps go.
    on_step: Arc<dyn Fn(&Step) + Send + Sync>,
}

impl ClaudeInterpreter {
    /// The apps' MCP servers Claude reads from to answer questions (RF-05), set by the connectors.
    pub fn set_mcp_servers(&self, servers: Vec<McpServer>) {
        *self.mcp_servers.write().unwrap() = servers;
    }

    /// Takes effect with the next summary; `effort` is `low`, `medium` or `high`.
    pub fn set_extract(&self, model: Option<&str>, effort: &'static str) {
        let model = model.unwrap_or(EXTRACT_MODEL).to_string();
        *self.extract.write().unwrap() = (model, effort);
    }

    /// Takes effect with the next phrase.
    pub fn set_model(&self, model: &str) {
        *self.model.write().unwrap() = model.into();
    }

    pub fn set_reachable(&self, reachable: bool) {
        self.reachable.store(reachable, Ordering::Relaxed);
        self.offline.store(false, Ordering::Relaxed);
    }

    /// The test MCP's `offline` scenario: unreachable, as if there were no internet.
    pub fn set_offline(&self) {
        self.reachable.store(false, Ordering::Relaxed);
        self.offline.store(true, Ordering::Relaxed);
    }

    pub fn offline(&self) -> bool {
        self.offline.load(Ordering::Relaxed)
    }

    /// Claude is answering: a phrase, a summary, a conversation.
    pub fn working(&self) -> bool {
        let slots = [&self.sidecar, &self.extractor, &self.copilot, &self.chat];
        slots.iter().any(|slot| slot.try_lock().is_err())
    }

    /// Esc in the bar: the phrase being answered stops and its reply never comes.
    pub fn cancel(&self) {
        self.cancel.notify_waiters();
    }
}

/// The read servers a phrase gets: only the offered modules', so a module that is off, or not the one picked, can't
/// be consulted; plus the screen's (RF-57), which is no module and is in `all` only while Settings allow it, and the
/// PC's (RF-71), which acts on Windows and Nexus whatever the phrase's module.
pub fn servers_for(all: &[McpServer], modules: &[ModuleSpec]) -> Vec<McpServer> {
    all.iter()
        .filter(|server| {
            [SCREEN, PC].contains(&server.name.as_str())
                || modules.iter().any(|m| m.id == server.name)
        })
        .cloned()
        .collect()
}

#[async_trait]
impl Interpreter for ClaudeInterpreter {
    async fn interpret(
        &self,
        text: &str,
        image: Option<&Image>,
        current: Option<&Draft>,
        modules: &[ModuleSpec],
        picked: bool,
        piece: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        if !self.reachable.load(Ordering::Relaxed) {
            return Err(PortError::Unavailable(
                "Claude is unreachable (test scenario)".into(),
            ));
        }
        let mcp_servers = servers_for(&self.mcp_servers.read().unwrap(), modules);
        let names: Vec<_> = mcp_servers.iter().map(|s| s.name.as_str()).collect();
        log::info!(
            "interpret: Claude gets the read servers [{}]",
            names.join(", ")
        );
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let model = self.model.read().unwrap().clone();
        let request = protocol::Request {
            id,
            text,
            image,
            model: &model,
            modules: modules.iter().map(Into::into).collect(),
            current,
            mcp_servers: &mcp_servers,
            picked,
            language: crate::i18n::language(),
        };
        let limit = if text.contains(crate::core::pasted::OPEN) {
            PASTED_TIMEOUT
        } else {
            REPLY_TIMEOUT
        };
        let slot = &self.sidecar;
        // Made before the phrase goes, so an Esc right away isn't missed.
        let cancelled = self.cancel.notified();
        let mut forward = |text: &str| piece(text);
        let step = |called: &Step| (self.on_step)(called);
        let ask = process::ask_with_steps(
            slot,
            &self.node,
            &self.script,
            id,
            &request,
            limit,
            &mut forward,
            &step,
        );
        let outcome = tokio::select! {
            outcome = ask => Some(outcome),
            () = cancelled => None,
        };
        match outcome {
            Some(outcome) => outcome?.into_result(),
            None => {
                process::cancel(slot, id).await;
                Err(PortError::Failed("cancelled with Esc".into()))
            }
        }
    }
}

#[async_trait]
impl Extractor for ClaudeInterpreter {
    async fn extract(
        &self,
        instructions: &str,
        text: &str,
        schema: &Value,
    ) -> Result<Value, PortError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (model, effort) = self.extract.read().unwrap().clone();
        let request = protocol::ExtractRequest {
            id,
            model: &model,
            effort,
            extract: protocol::Extract {
                instructions,
                text,
                schema,
            },
        };
        let slot = &self.extractor;
        process::ask(
            slot,
            &self.node,
            &self.script,
            id,
            &request,
            EXTRACT_TIMEOUT,
            &mut |_| {},
        )
        .await?
        .into_output()
    }
}

/// Registers the interpreter with the model from Settings; the sidecar itself starts with the first phrase.
pub fn setup<R: Runtime>(app: &App<R>, model: Option<String>) -> tauri::Result<()> {
    // Tauri puts `externalBin` binaries next to the app's executable, without the target triple.
    let exe = std::env::current_exe()?;
    let node = exe.with_file_name("nexus-node.exe");
    let bundle = |name: &str| {
        let script = app.path().resolve(name, BaseDirectory::Resource)?;
        // Node can't load a Windows verbatim path (`\\?\C:\…`, as the resolver returns it): EISDIR on `C:`.
        let script = script.to_string_lossy();
        Ok::<_, tauri::Error>(PathBuf::from(script.trim_start_matches(r"\\?\")))
    };
    let script = bundle("sidecar.mjs")?;
    let reachable = Arc::new(AtomicBool::new(true));
    app.manage(Arc::new(runner::Runner::new(
        node.clone(),
        bundle("studyaid.mjs")?,
        app.path().app_data_dir()?.join("studyaid").join("claude"),
        reachable.clone(),
    )));
    let handle = app.handle().clone();
    let on_step = Arc::new(move |step: &Step| {
        // A window that is closed or not listening just misses it.
        let _ = handle.emit(STEP, step);
    });
    app.manage(ClaudeInterpreter {
        node,
        script,
        model: RwLock::new(model.unwrap_or_else(|| DEFAULT_MODEL.into())),
        extract: RwLock::new((EXTRACT_MODEL.into(), "high")),
        mcp_servers: RwLock::default(),
        sidecar: process::Slot::default(),
        extractor: process::Slot::default(),
        copilot: process::Slot::default(),
        chat: process::Slot::default(),
        code: process::Slot::default(),
        next_id: AtomicU64::default(),
        cancel: Notify::new(),
        reachable,
        offline: AtomicBool::default(),
        on_step,
    });
    Ok(())
}
