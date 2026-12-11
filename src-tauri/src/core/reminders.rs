//! RF-62: reminders and alarms ring at their time as a notification with Snooze and Done. One timer waits for the
//! next due one and is woken by every change; one whose time passed while Nexus was closed or the PC slept rings once,
//! marked late, never dropped.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Local, NaiveDate};
use tokio::sync::Notify;
use uuid::Uuid;

use super::notifications::{ALARM, REMINDER};
use crate::ports::reminders::{Reminder, ReminderStore};
use crate::ports::{Clock, Notification, NotificationAction, Notifier, PortError};

pub const SNOOZE: Duration = Duration::from_secs(10 * 60);
/// A button's id is this prefix and the reminder's id.
pub const SNOOZE_ACTION: &str = "reminders.snooze:";
pub const DONE_ACTION: &str = "reminders.done:";
/// Reminders another Claude app may set per day, so a loop can't flood the person with notifications.
pub const CLAUDE_DAILY_LIMIT: usize = 20;
/// Rung this long after its time, a reminder says it is late (Nexus was closed or the PC asleep).
const LATE_AFTER: Duration = Duration::from_secs(60);
/// A timer can stand still while the PC sleeps: the wait is cut to this, so after a wake the clock is read again.
pub const LONGEST_WAIT: Duration = Duration::from_secs(30);

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> SystemTime {
        SystemTime::now()
    }
}

#[derive(Debug, PartialEq, thiserror::Error)]
pub enum LimitError {
    #[error("{0} already set today's limit of reminders (20)")]
    TooMany(String),
}

pub struct Reminders {
    store: Arc<dyn ReminderStore>,
    clock: Arc<dyn Clock>,
    /// The person's language's text for an i18n key (`reminders.notification.title`).
    text: fn(&str) -> String,
    changed: Notify,
    /// Reminders each Claude caller set, by day.
    set_by: Mutex<HashMap<(String, NaiveDate), usize>>,
}

impl Reminders {
    pub fn new(
        store: Arc<dyn ReminderStore>,
        clock: Arc<dyn Clock>,
        text: fn(&str) -> String,
    ) -> Self {
        Self {
            store,
            clock,
            text,
            changed: Notify::new(),
            set_by: Mutex::default(),
        }
    }

    pub fn now_ms(&self) -> i64 {
        ms(self.clock.now())
    }

    /// `false` if it was saved before (a retried command).
    pub fn add(&self, reminder: &Reminder) -> Result<bool, PortError> {
        let added = self.store.add_reminder(reminder)?;
        self.changed.notify_one();
        Ok(added)
    }

    /// From another Claude app: counted against `caller`'s daily limit.
    pub fn add_from_claude(
        &self,
        caller: &str,
        reminder: &Reminder,
    ) -> Result<Result<(), LimitError>, PortError> {
        let day = local_day(self.now_ms());
        {
            let mut set_by = self.set_by.lock().unwrap();
            set_by.retain(|(_, d), _| *d == day);
            let count = set_by.entry((caller.to_string(), day)).or_default();
            if *count >= CLAUDE_DAILY_LIMIT {
                return Ok(Err(LimitError::TooMany(caller.to_string())));
            }
            *count += 1;
        }
        self.add(reminder)?;
        Ok(Ok(()))
    }

    pub fn upcoming(&self) -> Result<Vec<Reminder>, PortError> {
        self.store.upcoming_reminders()
    }

    pub fn cancel(&self, id: Uuid) -> Result<(), PortError> {
        self.store.delete_reminder(id)?;
        self.changed.notify_one();
        Ok(())
    }

    pub fn move_to(&self, id: Uuid, at_ms: i64) -> Result<bool, PortError> {
        let moved = self.store.move_reminder(id, at_ms)?;
        self.changed.notify_one();
        Ok(moved)
    }

    pub fn snooze(&self, id: Uuid) -> Result<bool, PortError> {
        self.move_to(id, ms(self.clock.now() + SNOOZE))
    }

    /// Done: it is gone.
    pub fn done(&self, id: Uuid) -> Result<(), PortError> {
        self.cancel(id)
    }

    /// Wakes when anything changed since the last wait.
    pub async fn changed(&self) {
        self.changed.notified().await
    }

    /// At start: drops what an earlier run rang, then rings what came due while Nexus was closed.
    pub fn start(&self, notifier: &dyn Notifier) -> Result<Due, PortError> {
        self.store.forget_rung()?;
        self.ring_due(notifier)
    }

    /// Rings every reminder whose time came, in order; says how many and when the next one is due.
    pub fn ring_due(&self, notifier: &dyn Notifier) -> Result<Due, PortError> {
        let now = self.now_ms();
        let mut rung = 0;
        for reminder in self.store.upcoming_reminders()? {
            if reminder.at_ms > now {
                return Ok(Due {
                    rung,
                    next_ms: Some(reminder.at_ms),
                });
            }
            let late = now - reminder.at_ms > LATE_AFTER.as_millis() as i64;
            // Shown first, then marked: a crash between the two rings it twice rather than never.
            if let Err(e) = notifier.notify(self.notification(&reminder, late)) {
                log::warn!("reminder not shown: {e}");
            }
            self.store.mark_rung(reminder.id)?;
            rung += 1;
        }
        Ok(Due {
            rung,
            next_ms: None,
        })
    }

    /// How long the timer may sleep before looking again.
    pub fn wait(&self, due: &Due) -> Duration {
        let now = self.now_ms();
        due.next_ms
            .map(|at| Duration::from_millis((at - now).max(0) as u64))
            .unwrap_or(LONGEST_WAIT)
            .min(LONGEST_WAIT)
    }

    fn notification(&self, reminder: &Reminder, late: bool) -> Notification {
        let text = self.text;
        let title = match (reminder.alarm, reminder.from_claude) {
            (true, _) => text("reminders.notification.alarm"),
            (false, true) => text("reminders.notification.fromClaude"),
            (false, false) => text("reminders.notification.title"),
        };
        let mut body = reminder.text.clone();
        if late {
            body = format!("{body} {}", text("reminders.notification.late"));
        }
        let action = |prefix: &str, label: &str| NotificationAction {
            id: format!("{prefix}{}", reminder.id),
            label: text(label),
        };
        Notification {
            kind: if reminder.alarm { ALARM } else { REMINDER }.into(),
            title,
            body,
            actions: vec![
                action(SNOOZE_ACTION, "reminders.notification.snooze"),
                action(DONE_ACTION, "reminders.notification.done"),
            ],
        }
    }
}

/// What `ring_due` did.
#[derive(Debug, PartialEq)]
pub struct Due {
    pub rung: usize,
    pub next_ms: Option<i64>,
}

pub fn ms(at: SystemTime) -> i64 {
    at.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn local_day(ms: i64) -> NaiveDate {
    DateTime::from_timestamp_millis(ms)
        .unwrap_or_default()
        .with_timezone(&Local)
        .date_naive()
}
