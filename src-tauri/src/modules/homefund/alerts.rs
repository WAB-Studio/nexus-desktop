//! RF-36: budgets that pass their threshold and scheduled payments coming due, read from HomeFund's own
//! `list_budgets` and `list_planned_payments` (it derives spent and due; Nexus only compares). Each is notified once
//! (`Notices`, remembered across restarts and updates); several found in one check make one notification.

use serde_json::Value;

use crate::core::notices::Notices;
use crate::core::options::list_rows;
use crate::i18n::text;
use crate::ports::Notification;

/// A budget is notified when it goes over its threshold, and again only after it went back under (a new period).
/// Another member's personal budget is theirs to watch.
pub fn budgets(notices: &Notices, budgets: &Value) {
    let mut over = Vec::new();
    for budget in rows(budgets) {
        let Some(id) = budget["id"].as_str() else {
            continue;
        };
        let kind = format!("homefund.budget.{id}");
        if budget["overThreshold"] != true {
            notices.resolved(&kind);
            continue;
        }
        let body = text("inbox.alerts.budget")
            .replace("{{name}}", budget["name"].as_str().unwrap_or_default())
            .replace("{{pct}}", &budget["thresholdPct"].to_string());
        over.push((
            kind,
            plain("homefund.budget", text("inbox.alerts.budgetTitle"), body),
        ));
    }
    notices.once_each("homefund.budget", over, |count| {
        plain(
            "homefund.budget",
            text("inbox.alerts.budgetTitle"),
            text("inbox.alerts.budgetMany").replace("{{count}}", &count.to_string()),
        )
    });
}

/// A pending payment is notified once, from its reminder day (or its due day when it has none).
pub fn payments(notices: &Notices, payments: &Value, today: &str) {
    let mut due = Vec::new();
    for payment in rows(payments).filter(|p| p["status"] == "pending") {
        let (Some(id), Some(date)) = (payment["id"].as_str(), payment["dueDate"].as_str()) else {
            continue;
        };
        if payment["remindOn"].as_str().unwrap_or(date) > today {
            continue;
        }
        let body = text("inbox.alerts.due")
            .replace(
                "{{description}}",
                payment["description"].as_str().unwrap_or_default(),
            )
            .replace("{{date}}", date);
        due.push((
            format!("homefund.due.{id}"),
            plain("homefund.due", text("inbox.alerts.dueTitle"), body),
        ));
    }
    notices.once_each("homefund.due", due, |count| {
        plain(
            "homefund.due",
            text("inbox.alerts.dueTitle"),
            text("inbox.alerts.dueMany").replace("{{count}}", &count.to_string()),
        )
    });
}

fn rows(list: &Value) -> impl Iterator<Item = &Value> {
    list_rows(list)
        .iter()
        .filter(|row| row["foreignOwner"].is_null() || row["foreignOwner"] == false)
}

fn plain(kind: &str, title: String, body: String) -> Notification {
    Notification {
        kind: kind.into(),
        title,
        body,
        actions: Vec::new(),
    }
}
