//! What keeps a card from being saved (RF-03, RF-10, R4-14). Worked out here, after every change the person makes,
//! so the card only shows it: a required field still empty, an amount out of range, an id not picked from the
//! app's list, products that don't add up to the total, or an amount in another currency than its account's.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::command::{Command, Labels};
use super::module::FieldFormat;

/// The card as the person left it, sent back by the UI.
#[derive(Debug, Clone, Deserialize)]
pub struct CardState {
    pub command: Command,
    #[serde(default)]
    pub labels: Labels,
    /// The card's `missing`: required fields the phrase didn't give.
    #[serde(default)]
    pub missing: Vec<String>,
    /// The currency of the account picked in each account field, from its list (UI only, never sent).
    #[serde(default)]
    pub currencies: Labels,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardProblems {
    pub can_save: bool,
    /// Required fields still empty.
    pub missing: Vec<String>,
    /// Amounts the app won't take, by JSON Pointer. An empty amount is `missing` (or being typed), not listed.
    pub amounts: BTreeMap<String, AmountProblem>,
    pub splits_gap: Option<SplitsGap>,
    pub currency: Option<CurrencyMismatch>,
}

/// The i18n key under `bar.errors` is the `kind`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AmountProblem {
    /// Not whole cents above zero.
    Amount,
    /// Past the schema's cap.
    AmountTooLarge { max: i64 },
}

/// RF-10: the products' cents and the total (`None` when the phrase gave none).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SplitsGap {
    pub sum: i64,
    pub total: Option<i64>,
}

/// R4-14: the amount's currency (its label, what the phrase said), the account's, and the one the app would record
/// it in (the payload's `currency`, else the account's).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CurrencyMismatch {
    pub amount: String,
    pub account: String,
    pub sent: String,
}

/// The account fields an amount is in, the one it left first (a transfer's amount is in its source's currency).
const ACCOUNTS: [&str; 3] = ["fromAccountId", "accountId", "toAccountId"];

/// `range`: the amounts the action's schema puts out of range, by JSON Pointer.
pub fn problems(
    card: &CardState,
    formats: &BTreeMap<String, FieldFormat>,
    range: BTreeMap<String, AmountProblem>,
) -> CardProblems {
    let payload = &card.command.payload;
    let missing: Vec<String> = card
        .missing
        .iter()
        .filter(|name| {
            matches!(payload.get(name.as_str()), None | Some(Value::Null))
                || payload[name.as_str()] == ""
        })
        .cloned()
        .collect();
    let mut amounts = BTreeMap::new();
    let values_valid = values_valid(payload, "", formats, &range, &mut amounts);
    let splits_gap = splits_gap(payload);
    let currency = currency_mismatch(card);
    CardProblems {
        can_save: missing.is_empty() && values_valid && splits_gap.is_none() && currency.is_none(),
        missing,
        amounts,
        splits_gap,
        currency,
    }
}

/// Every amount and picked id, at any depth, is one the app takes: an amount in range, an id from the app's list
/// (one that couldn't be checked is left empty).
fn values_valid(
    node: &Value,
    path: &str,
    formats: &BTreeMap<String, FieldFormat>,
    range: &BTreeMap<String, AmountProblem>,
    amounts: &mut BTreeMap<String, AmountProblem>,
) -> bool {
    let children: Vec<(String, String, &Value)> = match node {
        Value::Array(items) => items
            .iter()
            .enumerate()
            .map(|(i, item)| (String::new(), format!("{path}/{i}"), item))
            .collect(),
        Value::Object(map) => map
            .iter()
            .map(|(key, value)| (key.clone(), format!("{path}/{}", escape(key)), value))
            .collect(),
        _ => return true,
    };
    let mut valid = true;
    for (key, pointer, value) in children {
        valid &= match formats.get(&key) {
            Some(FieldFormat::Money) if value.is_null() => false,
            Some(FieldFormat::Money) => {
                let problem = match value.as_i64() {
                    Some(_) => range.get(&pointer).cloned(),
                    None => Some(AmountProblem::Amount),
                };
                problem.map(|p| amounts.insert(pointer, p)).is_none()
            }
            Some(FieldFormat::Options { .. }) => value.as_str().is_some_and(|id| !id.is_empty()),
            _ if key.is_empty() || value.is_object() || value.is_array() => {
                values_valid(value, &pointer, formats, range, amounts)
            }
            _ => true,
        };
    }
    valid
}

/// RF-10, R4-14: the rules `confirm` enforces again, so a command that never went through the card's Save (an old
/// UI, the test MCP) can't save products that don't add up or an amount in another currency than its account's.
pub fn confirm_refusal(card: &CardState) -> Option<String> {
    if let Some(gap) = splits_gap(&card.command.payload) {
        return Some(format!(
            "/splits: the products add up to {} but the total is {:?}",
            gap.sum, gap.total
        ));
    }
    currency_mismatch(card).map(|m| {
        format!(
            "/amountCents: an amount in {} on an account in {}",
            m.amount, m.account
        )
    })
}

fn escape(key: &str) -> String {
    key.replace('~', "~0").replace('/', "~1")
}

fn splits_gap(payload: &Value) -> Option<SplitsGap> {
    let splits = payload["splits"]
        .as_array()
        .filter(|splits| !splits.is_empty())?;
    let sum = splits
        .iter()
        .map(|split| split["amountCents"].as_i64().unwrap_or(0))
        .sum();
    let total = payload["amountCents"].as_i64();
    (total != Some(sum)).then_some(SplitsGap { sum, total })
}

/// A euro amount on a peso account would be saved as pesos, so Save waits until the person changes the account or
/// types the amount again. `None` when they agree or the account's currency isn't known.
fn currency_mismatch(card: &CardState) -> Option<CurrencyMismatch> {
    let payload = &card.command.payload;
    let amount = card.labels.get("/amountCents").filter(|c| !c.is_empty())?;
    let field = ACCOUNTS.iter().find(|name| payload[**name].is_string())?;
    let account = card
        .currencies
        .get(&format!("/{field}"))
        .filter(|c| !c.is_empty())?;
    let sent = payload["currency"]
        .as_str()
        .filter(|c| !c.is_empty())
        .unwrap_or(account);
    (amount != sent).then(|| CurrencyMismatch {
        amount: amount.clone(),
        account: account.clone(),
        sent: sent.to_string(),
    })
}
