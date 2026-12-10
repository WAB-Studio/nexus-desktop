//! RF-46: a subscription about to renew, or whose price went up, read from HomeFund's `list_subscriptions` (it
//! detects them; Nexus only compares dates and prices). Each renewal (id, next date) and each new price (id, last
//! amount) is told once, as a notification and an item in Nexus' Inbox, never again after a restart.

use chrono::{Datelike, NaiveDate};
use serde_json::Value;

use crate::core::notices::Notices;
use crate::core::notifications;
use crate::i18n::text_in;
use crate::ports::{InboxNotes, ModuleConnector, Notification, PortError};

/// A renewal is told from this many days before it.
const RENEWS_WITHIN: i64 = 2;
/// Past this many days a weekday name is ambiguous: the date is shown instead.
const WEEKDAY_WITHIN: i64 = 6;

/// Reads HomeFund's subscriptions and tells what is new. `today` is used only if HomeFund doesn't say its own.
pub async fn check(
    homefund: &dyn ModuleConnector,
    notices: &Notices,
    notes: &dyn InboxNotes,
    today: &str,
    spanish: bool,
) -> Result<usize, PortError> {
    let list = homefund
        .query("list_subscriptions", serde_json::json!({}))
        .await?;
    let today = list["today"].as_str().unwrap_or(today);
    let mut new = Vec::new();
    for subscription in list["subscriptions"].as_array().into_iter().flatten() {
        if let Some((kind, notification)) = notice(notices, subscription, today, spanish) {
            // Already marked as told: the notification still goes out.
            if let Err(e) = notes.add_note(&kind, &notification.title, &notification.body) {
                log::warn!("inbox note {kind} not saved: {e}");
            }
            new.push(notification);
        }
    }
    let count = new.len();
    notices.show_all("homefund.subscription", new, |count| Notification {
        kind: notifications::SUBSCRIPTION.into(),
        title: text_in(spanish, "inbox.subscriptions.title"),
        body: text_in(spanish, "inbox.subscriptions.many").replace("{{count}}", &count.to_string()),
        actions: Vec::new(),
    });
    Ok(count)
}

/// The renewal or the price rise not told yet, with its Inbox key. A renewal that comes with a new price says both,
/// and that price is not told again.
fn notice(
    notices: &Notices,
    subscription: &Value,
    today: &str,
    spanish: bool,
) -> Option<(String, Notification)> {
    let id = subscription["id"].as_str()?;
    let next = subscription["nextExpected"].as_str()?;
    let last = subscription["lastCents"].as_i64()?;
    let days = (date(next)? - date(today)?).num_days();
    let up = subscription["priceChange"] == "up";
    let renewal = format!("homefund.renewal.{id}.{next}");
    let raise = format!("homefund.price.{id}.{last}");
    // Both are asked, so a renewal also uses up its new price.
    let renews = (0..=RENEWS_WITHIN).contains(&days) && notices.first(&renewal);
    let raised = up && notices.first(&raise);
    if !renews && !raised {
        return None;
    }
    let currency = subscription["currency"].as_str().unwrap_or("COP");
    let mut body = text_in(spanish, "inbox.subscriptions.renews")
        .replace(
            "{{name}}",
            subscription["name"].as_str().unwrap_or_default(),
        )
        .replace("{{when}}", &when(next, days, spanish))
        .replace("{{amount}}", &money(last, currency, spanish));
    if up && let Some(previous) = subscription["previousCents"].as_i64() {
        body += &text_in(spanish, "inbox.subscriptions.before")
            .replace("{{amount}}", &money(previous, currency, spanish));
    }
    let (kind, title) = if renews {
        (renewal, "inbox.subscriptions.title")
    } else {
        (raise, "inbox.subscriptions.raisedTitle")
    };
    let notification = Notification {
        kind: notifications::SUBSCRIPTION.into(),
        title: text_in(spanish, title),
        body,
        actions: Vec::new(),
    };
    Some((kind, notification))
}

fn date(day: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()
}

/// "today", "on Thursday" within a week, else "on 2026-12-28".
fn when(next: &str, days: i64, spanish: bool) -> String {
    if days == 0 {
        return text_in(spanish, "inbox.subscriptions.today");
    }
    let day = match date(next) {
        Some(day) if (1..=WEEKDAY_WITHIN).contains(&days) => {
            let index = day.weekday().num_days_from_monday();
            text_in(spanish, &format!("inbox.subscriptions.weekdays.{index}"))
        }
        _ => next.to_string(),
    };
    text_in(spanish, "inbox.subscriptions.on").replace("{{day}}", &day)
}

/// Integer cents as the person reads them: "$44.900" in Spanish, "$44,900" in English; cents only when there are.
fn money(cents: i64, currency: &str, spanish: bool) -> String {
    let (group, decimal) = if spanish { ('.', ',') } else { (',', '.') };
    let digits = (cents.abs() / 100).to_string();
    let mut amount = String::from(if cents < 0 { "-" } else { "" });
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            amount.push(group);
        }
        amount.push(digit);
    }
    if cents % 100 != 0 {
        amount.push(decimal);
        amount += &format!("{:02}", cents.abs() % 100);
    }
    match currency {
        "COP" => format!("${amount}"),
        _ => format!("{amount} {currency}"),
    }
}
