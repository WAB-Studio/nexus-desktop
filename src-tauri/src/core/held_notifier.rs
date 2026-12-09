//! RF-37: while a meeting is being recorded, notifications wait and come out together when it ends.
//! It sits in front of the real `Notifier`, so whoever notifies gets it without knowing.

use std::sync::{Arc, Mutex};

use crate::ports::{Notifier, PortError};

pub struct HeldNotifier {
    inner: Arc<dyn Notifier>,
    /// `Some` while recording: what will be delivered at the end, in order.
    held: Mutex<Option<Vec<(String, String)>>>,
}

impl HeldNotifier {
    pub fn new(inner: Arc<dyn Notifier>) -> Self {
        Self {
            inner,
            held: Mutex::default(),
        }
    }

    /// Fed by the meetings state; when the last recording ends, delivers what was held.
    pub fn set_recording(&self, recording: bool) -> Result<(), PortError> {
        let released = {
            let mut held = self.held.lock().unwrap();
            if recording {
                held.get_or_insert_default();
                return Ok(());
            }
            held.take().unwrap_or_default()
        };
        released
            .iter()
            .try_for_each(|(title, body)| self.inner.notify(title, body))
    }
}

impl Notifier for HeldNotifier {
    fn notify(&self, title: &str, body: &str) -> Result<(), PortError> {
        if let Some(held) = self.held.lock().unwrap().as_mut() {
            held.push((title.into(), body.into()));
            return Ok(());
        }
        self.inner.notify(title, body)
    }
}
