//! Each action's payload: a subset of its HomeFund MCP tool's input (`apps/homefund/lib/mcp/` in shelf), with the
//! same field names. The card lists the fields in this order.

use serde_json::{Value, json};

fn id(description: &str) -> Value {
    json!({ "type": "string", "minLength": 1, "description": description })
}

/// Integer cents, never floats.
fn cents(description: &str) -> Value {
    json!({ "type": "integer", "minimum": 1, "description": description })
}

fn date(description: &str) -> Value {
    json!({ "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$", "description": description })
}

fn flag(description: &str) -> Value {
    json!({ "type": "boolean", "description": description })
}

fn currency() -> Value {
    json!({ "enum": ["COP", "USD"], "description": "Only if it differs from the account's" })
}

fn description() -> Value {
    json!({
        "type": "string",
        "minLength": 1,
        "description": "What and where (\"Ara — Mushrooms 250 g\"); never the payment method, account, time or receipt number"
    })
}

fn splits() -> Value {
    json!({
        "type": "array",
        "minItems": 1,
        "description": "One line per product; the amounts add up exactly to amountCents",
        "items": {
            "type": "object",
            "properties": {
                "description": { "type": "string", "description": "The product" },
                "amountCents": cents("The line's cents"),
                "categoryId": id("Most specific category from list_categories")
            },
            "required": ["categoryId", "amountCents"],
            "additionalProperties": false
        }
    })
}

fn labels() -> Value {
    json!({
        "type": "array",
        "items": { "type": "string", "minLength": 1 },
        "description": "Label ids or names from list_labels"
    })
}

/// An expense or income has a single category or splits, never neither.
fn categorized(mut schema: Value) -> Value {
    schema["anyOf"] = json!([{ "required": ["categoryId"] }, { "required": ["splits"] }]);
    schema
}

fn object(properties: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": false
    })
}

/// RF-10, `record_movement` with only a source account.
pub fn expense() -> Value {
    categorized(object(
        json!({
            "description": description(),
            "amountCents": cents("Total paid, in integer cents"),
            "currency": currency(),
            "fromAccountId": id("Asset or card account it was paid from (list_accounts)"),
            "categoryId": id("Category for the whole amount (list_categories), when there are no splits"),
            "splits": splits(),
            "forPerson": id("Who it was for: id or name from list_persons; still the payer's expense"),
            "labels": labels(),
            "occurredAt": date("YYYY-MM-DD, never in the future; today if left out"),
            "forHousehold": flag("A household expense paid from a personal account"),
            "awaitingCounterparty": flag("The account it was paid from is unknown")
        }),
        &["description", "amountCents", "fromAccountId"],
    ))
}

/// RF-10, `record_movement` with only a destination account.
pub fn income() -> Value {
    categorized(object(
        json!({
            "description": description(),
            "amountCents": cents("Total received, in integer cents"),
            "currency": currency(),
            "toAccountId": id("Account it arrived at (list_accounts)"),
            "categoryId": id("Category for the whole amount (list_categories), when there are no splits"),
            "splits": splits(),
            "fromPerson": id("Who paid back money spent for them: id or name from list_persons"),
            "contributedByMemberId": id("From whom (list_members); required for income to a fund account"),
            "labels": labels(),
            "occurredAt": date("YYYY-MM-DD, never in the future; today if left out"),
            "awaitingCounterparty": flag("The account it came from is unknown")
        }),
        &["description", "amountCents", "toAccountId"],
    ))
}

/// RF-11, `record_movement` with both accounts: money between the person's own accounts, never an expense.
pub fn transfer() -> Value {
    object(
        json!({
            "description": description(),
            "amountCents": cents("Amount that left fromAccountId, in integer cents"),
            "fromAccountId": id("Account the money left (list_accounts)"),
            "toAccountId": id("Account the money reached (list_accounts)"),
            "counterAmountCents": cents("Cents that arrived, only when the other account has another currency"),
            "occurredAt": date("YYYY-MM-DD, never in the future; today if left out")
        }),
        &["description", "amountCents", "fromAccountId", "toAccountId"],
    )
}

/// RF-11, `record_debt_payment`: a card or loan payment is a transfer to the liability.
pub fn debt_payment() -> Value {
    object(
        json!({
            "amountCents": cents("Amount paid, in integer cents in the asset's currency"),
            "fromAccountId": id("Asset account it was paid from (list_accounts)"),
            "toAccountId": id("The card or loan: a liability from list_accounts or list_debts"),
            "occurredOn": date("YYYY-MM-DD, never in the future; today if left out"),
            "extra": flag("An extra payment to a loan, all to principal")
        }),
        &["amountCents", "fromAccountId", "toAccountId"],
    )
}

/// RF-13, `settle_planned_payment`: records the pending payment's movement and marks it done.
pub fn settle_payment() -> Value {
    object(
        json!({
            "plannedPaymentId": id("Pending payment from list_planned_payments"),
            "occurredOn": date("YYYY-MM-DD the payment was made; today if left out")
        }),
        &["plannedPaymentId"],
    )
}

/// RF-13, `create_planned_payment`: a reminder is a planned payment; it moves no money.
pub fn reminder() -> Value {
    let mut schema = object(
        json!({
            "description": description(),
            "amountCents": cents("Amount, in integer cents in the account's currency"),
            "dueDate": date("YYYY-MM-DD it is due; may be in the future"),
            "remindOn": date("YYYY-MM-DD to be reminded, never after dueDate"),
            "fromAccountId": id("Account it will be paid from (list_accounts); left out for expected income"),
            "toAccountId": id("Account it will reach (list_accounts); left out for a payment"),
            "categoryId": id("Category (list_categories)")
        }),
        &["description", "amountCents", "dueDate"],
    );
    schema["anyOf"] = json!([{ "required": ["fromAccountId"] }, { "required": ["toAccountId"] }]);
    schema
}

/// RF-12, one item of `accept_deliveries`: the Inbox delivery's proposal, with what the person corrected. Every
/// field but `id` overrides the proposal; whatever is left out keeps what the message gave.
pub fn accept_delivery() -> Value {
    object(
        json!({
            "id": id("The Inbox delivery (list_inbox)"),
            "kind": { "enum": ["expense", "income", "transfer"], "description": "What the movement is" },
            "amountCents": cents("Amount, in integer cents"),
            "accountId": id("Account of an expense or income (list_accounts)"),
            "fromAccountId": id("Transfer: account the money left (list_accounts)"),
            "toAccountId": id("Transfer: account the money reached (list_accounts)"),
            "categoryId": id("Category for the whole amount (list_categories), when there are no splits"),
            "splits": splits(),
            "description": description(),
            "date": date("YYYY-MM-DD, never in the future"),
            "forPerson": id("Who it was for: id or name from list_persons; still the payer's expense"),
            "labels": labels()
        }),
        &["id"],
    )
}
