//! HomeFund (RF-10, RF-11, RF-13): expenses and income with splits, transfers, debt payments, scheduled payments
//! and reminders through HomeFund's MCP; budgets and everything else are read-only questions.

mod connector;
mod schemas;

pub use connector::HomeFundConnector;

use crate::adapters::mcp::McpTools;
use crate::core::module::{ActionSpec, ModuleSpec, ModuleView};

pub const ID: &str = "homefund";

/// The money model and how ids are read before writing, seeded from HomeFund's own MCP instructions (RF-41).
pub const DEFAULT_RULES: &str = include_str!("../../../../rules/homefund/rules.md");

pub const TOOLS: McpTools = McpTools {
    actions: &[
        ("expense", "record_movement"),
        ("income", "record_movement"),
        ("transfer", "record_movement"),
        ("debt_payment", "record_debt_payment"),
        ("settle_payment", "settle_planned_payment"),
        ("reminder", "create_planned_payment"),
    ],
    // The ids every payload needs come from the first three (the HomeFund MCP instructions require reading them
    // before writing); the rest answer questions (RF-05), budgets included (RF-13).
    queries: &[
        "list_accounts",
        "list_categories",
        "list_debts",
        "list_persons",
        "list_labels",
        "list_members",
        "list_planned_payments",
        "list_budgets",
        "list_movements",
        "get_movement",
        "movement_totals",
        "get_report",
        "get_dashboard",
        "spending_patterns",
        "list_merchants",
        "get_debt",
    ],
};

/// `rules`: the person's copy of `DEFAULT_RULES`.
pub fn spec(rules: String) -> ModuleSpec {
    let action = |name, schema| ActionSpec { name, schema };
    ModuleSpec {
        id: ID,
        actions: vec![
            action("expense", schemas::expense()),
            action("income", schemas::income()),
            action("transfer", schemas::transfer()),
            action("debt_payment", schemas::debt_payment()),
            action("settle_payment", schemas::settle_payment()),
            action("reminder", schemas::reminder()),
        ],
        rules,
        view: ModuleView::Web {
            url: "https://homefundapp.vercel.app",
        },
        enabled_by_default: true,
        check: None,
    }
}
