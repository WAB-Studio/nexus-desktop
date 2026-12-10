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
        match self.memory.first_notice(kind) {
            Ok(true) => {}
            Ok(false) => return,
            // Unsure whether it was told: silence, never a repeat.
            Err(e) => {
                log::warn!("notice {kind} not remembered: {e}");
                return;
            }
        }
        if let Err(e) = self.notifier.notify(notification) {
            log::warn!("notice {kind} not shown: {e}");
        }
    }

    /// The condition ended: the next time it happens is notified again.
    pub fn resolved(&self, kind: &str) {
        if let Err(e) = self.memory.forget_notice(kind) {
            log::warn!("notice {kind} not forgotten: {e}");
        }
    }
}
