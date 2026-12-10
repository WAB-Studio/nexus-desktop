//! RF-36, RF-39: what a background loop tells the person. A condition (a missing key, a budget over its limit) is
//! notified once: its retries, a restart or an update stay quiet, and several items hitting it together make that
//! one notification. The views show what still waits.

use std::sync::Arc;

use crate::ports::{NoticeMemory, Notification, Notifier};

pub struct Notices {
    notifier: Arc<dyn Notifier>,
    memory: Arc<dyn NoticeMemory>,
}

impl Notices {
    pub fn new(notifier: Arc<dyn Notifier>, memory: Arc<dyn NoticeMemory>) -> Self {
        Self { notifier, memory }
    }

    /// Shows `notification` only if `kind` wasn't notified since it was last `resolved`.
    pub fn once(&self, kind: &str, notification: Notification) {
        if self.first(kind) {
            self.show(kind, 1, notification);
        }
    }

    /// Several conditions of one `group` found together (`kind`, its notification): the new ones make one
    /// notification, `many` with their count when there are more than one.
    pub fn once_each(
        &self,
        group: &str,
        found: Vec<(String, Notification)>,
        many: impl FnOnce(usize) -> Notification,
    ) {
        let new = found
            .into_iter()
            .filter(|(kind, _)| self.first(kind))
            .map(|(_, notification)| notification)
            .collect();
        self.show_all(group, new, many);
    }

    /// Conditions of one `group` already checked with `first`: one notification, `many` when there are several.
    pub fn show_all(
        &self,
        group: &str,
        mut new: Vec<Notification>,
        many: impl FnOnce(usize) -> Notification,
    ) {
        match new.len() {
            0 => {}
            1 => self.show(group, 1, new.remove(0)),
            count => self.show(group, count, many(count)),
        }
    }

    /// The condition ended: the next time it happens is notified again.
    pub fn resolved(&self, kind: &str) {
        if let Err(e) = self.memory.forget_notice(kind) {
            log::warn!("notice {kind} not forgotten: {e}");
        }
    }

    /// Marks `kind` as told: `true` only the first time since it was last `resolved`.
    pub fn first(&self, kind: &str) -> bool {
        // Unsure whether it was told: silence, never a repeat.
        self.memory.first_notice(kind).unwrap_or_else(|e| {
            log::warn!("notice {kind} not remembered: {e}");
            false
        })
    }

    /// One info line per notification, so a tester can count them in nexus.log.
    fn show(&self, kind: &str, count: usize, notification: Notification) {
        match self.notifier.notify(notification) {
            Ok(()) => log::info!("notification shown: {kind} (count {count})"),
            Err(e) => log::warn!("notification {kind} not shown: {e}"),
        }
    }
}
