//! TimeLog: the tracker that replaces ActivityWatch and the uploader (RF-20 to RF-24, RNF-09). The bar only asks it
//! questions; its one write is a block of time such as a recorded meeting's time (RF-44), sent by Meetings, never proposed by Claude.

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

/// TimeLog's MCP (`apps/timelog/lib/mcp/tools.ts` in `WAB-Studio/shelf`). `log_block` and `list_projects` are
/// new there (RF-44): a block (`kind` meeting or study) is written once per command id, and its `trackedSeconds` of
/// app time already uploaded are relabelled to the project rather than added.
pub const TOOLS: McpTools = McpTools {
    actions: &[("log_block", "log_block")],
    queries: &[
        "get_day",
        "get_week",
        "get_range",
        "get_daily",
        "list_projects",
    ],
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
