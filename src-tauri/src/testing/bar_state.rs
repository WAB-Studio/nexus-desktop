//! RNF-07: what the bar shows now, as the bar reports it (`report_bar_state`), for `read_state` and `wait_bar`.
//! Kept only while a test run is on: outside one, the bar's cards never leave it.

use std::time::Duration;

use serde_json::{Value, json};
use tokio::sync::watch;
use tokio::time::timeout;

pub struct BarState(watch::Sender<Value>);

impl Default for BarState {
    fn default() -> Self {
        Self(watch::channel(idle()).0)
    }
}

impl BarState {
    /// `{ state: idle | thinking | card | answer | choices | error, ... }`.
    pub(super) fn set(&self, state: Value) {
        self.0.send_replace(state);
    }

    pub(super) fn clear(&self) {
        self.0.send_replace(idle());
    }

    pub(super) fn get(&self) -> Value {
        self.0.borrow().clone()
    }

    /// As soon as the bar isn't `thinking`, or after `limit` as it is then.
    pub(super) async fn settled(&self, limit: Duration) -> Value {
        let mut changes = self.0.subscribe();
        let _ = timeout(limit, changes.wait_for(|s| s["state"] != "thinking")).await;
        self.get()
    }
}

fn idle() -> Value {
    json!({ "state": "idle" })
}
