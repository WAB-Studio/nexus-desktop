//! RNF-07: what Nexus told the person during a test run (notifications and the bar's one-line notices), for
//! `read_state`. Kept only while a run is on.

use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use super::fakes::now_ms;
use crate::core::held_notifier::HeldNotifier;
use crate::ports::{Notification, Notifier, PortError};

#[derive(Default)]
pub struct Notices(Mutex<Option<Vec<Value>>>);

impl Notices {
    /// Starts (or restarts) an empty list.
    pub(super) fn start(&self) {
        *self.0.lock().unwrap() = Some(Vec::new());
    }

    pub(super) fn stop(&self) {
        *self.0.lock().unwrap() = None;
    }

    pub(super) fn list(&self) -> Vec<Value> {
        self.0.lock().unwrap().clone().unwrap_or_default()
    }

    fn push(&self, mut notice: Value) {
        if let Some(list) = self.0.lock().unwrap().as_mut() {
            notice["atMs"] = json!(now_ms());
            list.push(notice);
        }
    }

    /// A one-line notice the bar shows, like `claude_unavailable`.
    pub fn bar(&self, notice: &str) {
        self.push(json!({ "kind": "bar", "notice": notice }));
    }
}

/// In front of the `HeldNotifier`, so it sees every notification and whether a meeting held it.
pub struct RecordingNotifier {
    pub(super) inner: Arc<HeldNotifier>,
    pub(super) notices: Arc<Notices>,
}

impl Notifier for RecordingNotifier {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        let actions: Vec<_> = notification
            .actions
            .iter()
            .map(|a| json!({ "id": a.id, "label": a.label }))
            .collect();
        self.notices.push(json!({
            "kind": "notification",
            "title": notification.title,
            "body": notification.body,
            "actions": actions,
            "held": self.inner.holding(),
        }));
        self.inner.notify(notification)
    }
}
