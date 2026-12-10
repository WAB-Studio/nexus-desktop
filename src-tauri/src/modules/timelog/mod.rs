//! TimeLog: the tracker that replaces ActivityWatch and the uploader (RF-20 to RF-24, RNF-09). It has no actions:
//! the bar only asks it questions, through TimeLog's read-only MCP tools.

pub mod event;
pub mod rules;
pub mod runtime;
pub mod service;
pub mod summary;
pub mod tracker;
pub mod upload;

pub use runtime::setup;

use crate::adapters::mcp::McpTools;
use crate::core::module::{ModuleSpec, ModuleView};

pub const ID: &str = "timelog";

/// How Claude reads TimeLog to answer questions about the person's time.
pub const DEFAULT_RULES: &str = include_str!("../../../../rules/timelog/rules.md");

/// Every tool of TimeLog's MCP (`apps/timelog/lib/mcp/tools.ts` in `WAB-Studio/shelf`) is read-only.
pub const TOOLS: McpTools = McpTools {
    actions: &[],
    queries: &["get_day", "get_week", "get_range", "get_daily"],
};

/// `rules`: the person's copy of `DEFAULT_RULES`.
pub fn spec(rules: String) -> ModuleSpec {
    ModuleSpec {
        id: ID,
        actions: Vec::new(),
        rules,
        view: ModuleView::Web {
            url: "https://timelog-delta.vercel.app",
        },
        enabled_by_default: true,
        check: None,
    }
}
