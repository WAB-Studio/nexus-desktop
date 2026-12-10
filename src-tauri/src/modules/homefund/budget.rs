//! RF-44: an expense card says when it would take its category's budget to 90 % or past it. Only a warning: it
//! never blocks Save. HomeFund's `list_budgets` already derives each budget's spent cents for the period around
//! `anchorDate`, so Nexus only adds the card's amount and compares.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use serde_json::{Value, json};

use crate::core::command::{Draft, Labels};
use crate::core::options::list_rows;
use crate::ports::{ModuleConnector, PortError};

/// Warned from this share of the limit on.
const NEAR_PCT: i64 = 90;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetWarning {
    /// The budget's name, else the category's label on the card.
    pub name: String,
    /// Spent in the period with this card's amount.
    pub spent_cents: i64,
    pub limit_cents: i64,
    pub currency: Option<String>,
    pub over: bool,
}

/// The budgets read in this bar session, by anchor date: the card stays fast while the amount is edited. Forgotten
/// each time the bar is shown.
static BUDGETS: Mutex<Option<HashMap<String, Value>>> = Mutex::new(None);

pub fn forget() {
    *BUDGETS.lock().unwrap_or_else(PoisonError::into_inner) = None;
}

/// Reads the budgets once per bar session and date, then compares.
pub async fn check(
    homefund: &dyn ModuleConnector,
    draft: &Draft,
) -> Result<Option<BudgetWarning>, PortError> {
    let command = &draft.command;
    if command.action != "expense" {
        return Ok(None);
    }
    let anchor = command.payload["occurredAt"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    let cached = BUDGETS
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .as_ref()
        .and_then(|session| session.get(&anchor).cloned());
    let budgets = match cached {
        Some(budgets) => budgets,
        None => {
            let arguments = if anchor.is_empty() {
                json!({})
            } else {
                json!({ "anchorDate": anchor })
            };
            let budgets = homefund.query("list_budgets", arguments).await?;
            BUDGETS
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .get_or_insert_default()
                .insert(anchor, budgets.clone());
            budgets
        }
    };
    Ok(warning(&command.payload, &draft.labels, &budgets))
}

/// The most pressing budget the expense touches: one it passes before one it nears.
pub fn warning(payload: &Value, labels: &Labels, budgets: &Value) -> Option<BudgetWarning> {
    let amounts = by_category(payload, labels);
    let currency = payload["currency"]
        .as_str()
        .or(labels.get("/amountCents").map(String::as_str));
    list_rows(budgets)
        .iter()
        .filter(|b| b["foreignOwner"] != true)
        .filter(|b| b["accountId"].is_null() || b["accountId"] == payload["fromAccountId"])
        .filter(|b| b["labelId"].is_null() || has_label(payload, &b["labelId"]))
        .filter(|b| {
            currency.is_none() || b["currency"].is_null() || b["currency"].as_str() == currency
        })
        .filter_map(|b| {
            let (amount, label) = amounts.get(b["categoryId"].as_str()?)?;
            let limit = b["limitCents"].as_i64().filter(|limit| *limit > 0)?;
            let spent = b["spentCents"].as_i64().unwrap_or(0) + amount;
            (spent * 100 >= limit * NEAR_PCT).then(|| BudgetWarning {
                name: b["name"].as_str().unwrap_or(label).to_owned(),
                spent_cents: spent,
                limit_cents: limit,
                currency: b["currency"].as_str().or(currency).map(str::to_owned),
                over: spent > limit,
            })
        })
        // Cross-multiplied: the higher share of its limit, without floats.
        .max_by(|a, b| {
            (a.spent_cents as i128 * b.limit_cents as i128)
                .cmp(&(b.spent_cents as i128 * a.limit_cents as i128))
        })
}

/// The card's amount per category id, with that category's label: the splits', else the whole amount's.
fn by_category<'a>(payload: &Value, labels: &'a Labels) -> HashMap<String, (i64, &'a str)> {
    let mut amounts = HashMap::new();
    let mut add = |category: &Value, cents: &Value, path: String| {
        if let (Some(id), Some(cents)) = (category.as_str(), cents.as_i64()) {
            let label = labels.get(&path).map_or("", String::as_str);
            let entry = amounts.entry(id.to_owned()).or_insert((0, label));
            entry.0 += cents;
        }
    };
    match payload["splits"].as_array() {
        Some(splits) => {
            for (i, split) in splits.iter().enumerate() {
                add(
                    &split["categoryId"],
                    &split["amountCents"],
                    format!("/splits/{i}/categoryId"),
                );
            }
        }
        None => add(
            &payload["categoryId"],
            &payload["amountCents"],
            "/categoryId".into(),
        ),
    }
    amounts
}

fn has_label(payload: &Value, label: &Value) -> bool {
    payload["labels"]
        .as_array()
        .is_some_and(|labels| labels.contains(label))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn budgets() -> Value {
        json!([
            { "id": "b1", "name": "Restaurantes", "categoryId": "cat-food", "limitCents": 40000000,
              "spentCents": 37000000, "currency": "COP", "accountId": null, "labelId": null, "foreignOwner": false },
            { "id": "b2", "name": "Transporte", "categoryId": "cat-transport", "limitCents": 10000000,
              "spentCents": 0, "currency": "COP", "accountId": null, "labelId": null, "foreignOwner": false }
        ])
    }

    fn expense(category: &str, cents: i64) -> Value {
        json!({ "amountCents": cents, "categoryId": category, "fromAccountId": "acc-card" })
    }

    #[test]
    fn an_expense_past_its_budget_warns_with_the_new_total() {
        let warning = warning(&expense("cat-food", 4200000), &Labels::new(), &budgets()).unwrap();
        assert_eq!(
            warning,
            BudgetWarning {
                name: "Restaurantes".into(),
                spent_cents: 41200000,
                limit_cents: 40000000,
                currency: Some("COP".into()),
                over: true,
            }
        );
    }

    #[test]
    fn it_warns_from_ninety_percent_and_stays_quiet_below() {
        let near = warning(&expense("cat-food", 100000), &Labels::new(), &budgets()).unwrap();
        assert!(!near.over);
        assert_eq!(
            warning(
                &expense("cat-transport", 500000),
                &Labels::new(),
                &budgets()
            ),
            None
        );
    }

    #[test]
    fn splits_count_per_category_and_other_budgets_are_skipped() {
        let mut list = budgets();
        list[0]["foreignOwner"] = json!(true);
        let payload = json!({ "amountCents": 9500000, "fromAccountId": "acc-card", "splits": [
            { "categoryId": "cat-transport", "amountCents": 4500000 },
            { "categoryId": "cat-transport", "amountCents": 5000000 },
            { "categoryId": "cat-food", "amountCents": 9000000 }
        ]});
        let warning = warning(&payload, &Labels::new(), &list).unwrap();
        assert_eq!(
            (warning.name.as_str(), warning.spent_cents),
            ("Transporte", 9500000)
        );
    }
}
