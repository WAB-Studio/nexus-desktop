use std::sync::Mutex;
use std::time::SystemTime;

use crate::modules::timelog::event::ActivityEvent;
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

/// TimeLog events in memory: for tests, and in the app until the encrypted store (T01) is wired in.
#[derive(Default)]
pub struct MemoryActivityStore(Mutex<Vec<ActivityEvent>>);

impl ActivityStore for MemoryActivityStore {
    fn save(&self, event: &ActivityEvent) -> Result<(), PortError> {
        let mut events = self.0.lock().unwrap();
        match events.iter_mut().rev().find(|kept| kept.id == event.id) {
            Some(kept) => *kept = event.clone(),
            None => events.push(event.clone()),
        }
        Ok(())
    }

    fn between(&self, from: SystemTime, to: SystemTime) -> Result<Vec<ActivityEvent>, PortError> {
        let mut found: Vec<_> = self
            .0
            .lock()
            .unwrap()
            .iter()
            .filter(|event| event.end > from && event.start < to)
            .cloned()
            .collect();
        found.sort_by_key(|event| event.start);
        Ok(found)
    }
}
