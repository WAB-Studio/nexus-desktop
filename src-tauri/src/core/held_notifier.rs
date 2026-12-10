//! RF-37: while a meeting is being recorded, notifications wait and come out together when it ends.
//! It sits in front of the real `Notifier`, so whoever notifies gets it without knowing.

use std::sync::{Arc, Mutex};

use crate::ports::{Notification, Notifier, PortError};

pub struct HeldNotifier {
    inner: Arc<dyn Notifier>,
    /// `Some` while recording: what will be delivered at the end, in order.
    held: Mutex<Option<Vec<Notification>>>,
}

impl HeldNotifier {
    pub fn new(inner: Arc<dyn Notifier>) -> Self {
        Self {
            inner,
            held: Mutex::default(),
        }
    }

    pub fn holding(&self) -> bool {
        self.held.lock().unwrap().is_some()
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
            .into_iter()
            .try_for_each(|notification| self.inner.notify(notification))
    }
}

impl Notifier for HeldNotifier {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        if let Some(held) = self.held.lock().unwrap().as_mut() {
            held.push(notification);
            return Ok(());
        }
        self.inner.notify(notification)
    }
}
