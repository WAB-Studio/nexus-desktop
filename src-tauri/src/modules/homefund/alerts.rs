//! RF-36: budgets that pass their threshold and scheduled payments coming due, read from HomeFund's own
//! `list_budgets` and `list_planned_payments` (it derives spent and due; Nexus only compares).

use std::collections::HashSet;

use serde_json::Value;

use crate::i18n::text;
use crate::ports::Notification;

/// What was already notified while the app runs.
#[derive(Default)]
pub struct Alerts {
    over: HashSet<String>,
    due: HashSet<String>,
}

impl Alerts {
    /// A budget is notified when it goes over its threshold, and again only after it went back under (a new
    /// period). Another member's personal budget is theirs to watch.
    pub fn budgets(&mut self, budgets: &Value) -> Vec<Notification> {
        let mut notifications = Vec::new();
        let mut over = HashSet::new();
        for budget in rows(budgets).filter(|b| b["overThreshold"] == true) {
            let Some(id) = budget["id"].as_str() else {
                continue;
            };
            over.insert(id.to_string());
            if !self.over.contains(id) {
                let body = text("inbox.alerts.budget")
                    .replace("{{name}}", budget["name"].as_str().unwrap_or_default())
                    .replace("{{pct}}", &budget["thresholdPct"].to_string());
                notifications.push(plain(text("inbox.alerts.budgetTitle"), body));
            }
        }
        self.over = over;
        notifications
    }

    /// A pending payment is notified once, from its reminder day (or its due day when it has none).
    pub fn payments(&mut self, payments: &Value, today: &str) -> Vec<Notification> {
        let mut notifications = Vec::new();
        for payment in rows(payments).filter(|p| p["status"] == "pending") {
            let (Some(id), Some(due)) = (payment["id"].as_str(), payment["dueDate"].as_str())
            else {
                continue;
            };
            let from = payment["remindOn"].as_str().unwrap_or(due);
            if from <= today && self.due.insert(id.to_string()) {
                let body = text("inbox.alerts.due")
                    .replace(
                        "{{description}}",
                        payment["description"].as_str().unwrap_or_default(),
                    )
                    .replace("{{date}}", due);
                notifications.push(plain(text("inbox.alerts.dueTitle"), body));
            }
        }
        notifications
    }
}

/// MCP's structured content is an object, so a list may come wrapped (`{ "budgets": [...] }`), as in the Inbox's.
fn rows(list: &Value) -> impl Iterator<Item = &Value> {
    let list = match list {
        Value::Object(fields) => fields.values().find(|value| value.is_array()),
        list => Some(list),
    };
    list.and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|row| row["foreignOwner"].is_null() || row["foreignOwner"] == false)
}

fn plain(title: String, body: String) -> Notification {
    Notification {
        title,
        body,
        actions: Vec::new(),
    }
}
