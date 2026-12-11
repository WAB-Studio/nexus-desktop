//! Each action's payload: a subset of its HomeFund MCP tool's input (`apps/homefund/lib/mcp/` in shelf), with the
//! same field names. The card lists the fields in this order; `"x-card"` says how a field shows on it (RF-03).

use serde_json::{Value, json};

fn id(description: &str) -> Value {
    json!({ "type": "string", "minLength": 1, "description": description })
}

/// An id the card lets the person pick from `tool`'s rows, shown by their `label`.
fn pick(description: &str, tool: &str, label: &str) -> Value {
    let mut schema = id(description);
    schema["x-card"] = json!({ "kind": "options", "tool": tool, "label": label });
    schema
}

/// A field the card never shows (`"x-hidden"`); it is still validated and sent.
fn hidden(mut schema: Value) -> Value {
    schema["x-hidden"] = json!(true);
    schema
}

fn account(description: &str) -> Value {
    pick(description, "list_accounts", "name")
}

fn category(description: &str) -> Value {
    pick(description, "list_categories", "name")
}

fn person(description: &str) -> Value {
    pick(description, "list_persons", "name")
}

/// Integer cents, never floats: above zero and below a cap no household amount reaches, so a typo or a number past
/// what JavaScript holds exactly never reaches HomeFund. Claude still writes the amount the phrase says, out of
/// range too: the card shows it with the reason (the sidecar leaves the range out of Claude's schema).
fn cents(description: &str) -> Value {
    json!({
        "type": "integer",
        "minimum": 1,
        "maximum": MAX_CENTS,
        "description": format!("{description}; the amount the phrase says, even 0 or a huge one (the card tells the person)"),
        "x-card": { "kind": "money" }
    })
}

/// 10^12 cents: ten thousand million in the account's currency. The card reads it from here (`core::card_check`).
const MAX_CENTS: i64 = 1_000_000_000_000;

/// A date the card always shows, so the person sees it before Enter.
const ON_CARD: &str = "YYYY-MM-DD, never in the future; today unless the phrase says otherwise";

fn date(description: &str) -> Value {
    json!({
        "type": "string",
        "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
        "format": "date",
        "description": description,
        "x-card": { "kind": "date" }
    })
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
        "description": "One line per product, each with the amount the phrase gives it; amountCents keeps the total the phrase says even when the lines don't add up to it (the card shows the gap to the person)",
        "items": {
            "type": "object",
            "properties": {
                "description": { "type": "string", "description": "The product" },
                "amountCents": cents("The line's cents"),
                "categoryId": category("Most specific category from list_categories")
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
            "fromAccountId": account("Asset or card account it was paid from (list_accounts)"),
            "categoryId": category("Category for the whole amount (list_categories), when there are no splits"),
            "splits": splits(),
            "forPerson": person("Who it was for: id or name from list_persons; still the payer's expense"),
            "labels": labels(),
            "occurredAt": date(ON_CARD),
            "forHousehold": flag("A household expense paid from a personal account"),
            "awaitingCounterparty": flag("The account it was paid from is unknown")
        }),
        // The date is required so the card always shows it ("yesterday" can be fixed there).
        &["description", "amountCents", "fromAccountId", "occurredAt"],
    ))
}

/// RF-10, `record_movement` with only a destination account.
pub fn income() -> Value {
    categorized(object(
        json!({
            "description": description(),
            "amountCents": cents("Total received, in integer cents"),
            "currency": currency(),
            "toAccountId": account("Account it arrived at (list_accounts)"),
            "categoryId": category("Category for the whole amount (list_categories), when there are no splits"),
            "splits": splits(),
            "fromPerson": person("Who paid back money spent for them: id or name from list_persons"),
            "contributedByMemberId": pick(
                "From whom (list_members); required for income to a fund account",
                "list_members",
                "name"
            ),
            "labels": labels(),
            "occurredAt": date(ON_CARD),
            "awaitingCounterparty": flag("The account it came from is unknown")
        }),
        &["description", "amountCents", "toAccountId", "occurredAt"],
    ))
}

/// RF-11, `record_movement` with both accounts: money between the person's own accounts, never an expense.
pub fn transfer() -> Value {
    object(
        json!({
            "description": description(),
            "amountCents": cents("Amount that left fromAccountId, in integer cents"),
            "fromAccountId": account("Account the money left (list_accounts)"),
            "toAccountId": account("Account the money reached (list_accounts)"),
            "counterAmountCents": cents("Cents that arrived, only when the other account has another currency"),
            "occurredAt": date(ON_CARD)
        }),
        // The date is required so the card always shows it.
        &[
            "description",
            "amountCents",
            "fromAccountId",
            "toAccountId",
            "occurredAt",
        ],
    )
}

/// RF-11, `record_debt_payment`: a card or loan payment is a transfer to the liability.
pub fn debt_payment() -> Value {
    object(
        json!({
            "amountCents": cents(
                "Amount paid, in integer cents in the asset's currency; its label is that account's currency (\"COP\")"
            ),
            "fromAccountId": account("Asset account it was paid from (list_accounts)"),
            "toAccountId": account("The card or loan: a liability from list_accounts or list_debts"),
            "occurredOn": date(ON_CARD),
            "extra": flag("An extra payment to a loan, all to principal")
        }),
        &["amountCents", "fromAccountId", "toAccountId", "occurredOn"],
    )
}

/// RF-13, `settle_planned_payment`: records the pending payment's movement and marks it done.
pub fn settle_payment() -> Value {
    object(
        json!({
            "plannedPaymentId": pick(
                "Pending payment from list_planned_payments",
                "list_planned_payments",
                "description"
            ),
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
            "fromAccountId": account("Account it will be paid from (list_accounts); left out for expected income"),
            "toAccountId": account("Account it will reach (list_accounts); left out for a payment"),
            "categoryId": category("Category (list_categories)")
        }),
        &["description", "amountCents", "dueDate"],
    );
    schema["anyOf"] = json!([{ "required": ["fromAccountId"] }, { "required": ["toAccountId"] }]);
    schema
}

/// RF-10, `create_person` with `alreadyOwed`: an old debt to the person that left no account and moves no money
/// today. Flat on the card; the connector nests it as the tool takes it.
pub fn already_owed() -> Value {
    object(
        json!({
            "name": { "type": "string", "minLength": 1, "maxLength": 80, "description": "Who owes it" },
            "amountCents": cents("What they owe, in integer cents"),
            "currency": { "enum": ["COP", "USD"], "description": "The debt's currency" },
            "since": date("YYYY-MM-DD since when it is owed, never in the future; today if the phrase doesn't say")
        }),
        &["name", "amountCents", "currency", "since"],
    )
}

/// RF-12, one item of `accept_deliveries`: the Inbox delivery's proposal, with what the person corrected. Every
/// field but `id` overrides the proposal; whatever is left out keeps what the message gave.
pub fn accept_delivery() -> Value {
    object(
        json!({
            // Never on the card: the delivery is checked against list_inbox on confirm, and a correction keeps it.
            "id": hidden(pick("The Inbox delivery (list_inbox)", "list_inbox", "rawText")),
            "kind": hidden(json!({ "enum": ["expense", "income", "transfer"], "description": "What the movement is" })),
            "amountCents": cents("Amount, in integer cents"),
            "accountId": account("Account of an expense or income (list_accounts)"),
            "fromAccountId": account("Transfer: account the money left (list_accounts)"),
            "toAccountId": account("Transfer: account the money reached (list_accounts)"),
            "categoryId": category("Category for the whole amount (list_categories), when there are no splits"),
            "splits": splits(),
            "description": description(),
            "date": date("YYYY-MM-DD, never in the future"),
            "forPerson": person("Who it was for: id or name from list_persons; still the payer's expense"),
            "labels": labels()
        }),
        &["id"],
    )
}
