//! HomeFund (RF-10, RF-11, RF-13): expenses and income with splits, transfers, debt payments, scheduled payments
//! and reminders through HomeFund's MCP; budgets and everything else are read-only questions. The Inbox (RF-12,
//! RF-15), the desktop notifications (RF-36, RF-46) and the Gmail reader (RF-14) live in `inbox`, `alerts`,
//! `subscriptions`, `gmail` and `runtime`.

mod alerts;
mod connector;
pub mod gmail;
pub mod inbox;
mod money;
pub mod review;
mod review_prompt;
pub mod runtime;
mod schemas;
pub mod subscriptions;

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
        ("already_owed", "create_person"),
        // The Inbox (RF-12): the card's Edit is an `accept_delivery`; reject and save come from the Inbox view.
        ("accept_delivery", "accept_deliveries"),
        ("reject_delivery", "reject_deliveries"),
        ("save_recipient", "save_recipient"),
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
        "list_inbox",
        "list_subscriptions",
        // The Inbox review (RF-61) checks who an account number is before proposing.
        "list_recipients",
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
            action("already_owed", schemas::already_owed()),
            action("accept_delivery", schemas::accept_delivery()),
        ],
        rules,
        view: ModuleView::Web {
            url: "https://homefundapp.vercel.app",
        },
        enabled_by_default: true,
        check: Some(money::check),
    }
}
