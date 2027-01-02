//! Something heavy kept while it is used: loaded on use, one at a time, and let go a while after the last use, a minute if
//! nothing else is said, so it doesn't count against the RAM at rest (RNF-02). A model, a voice, a server.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use crate::ports::PortError;

const IDLE: Duration = Duration::from_secs(60);

pub struct Resident<T> {
    held: Arc<Mutex<Option<T>>>,
    /// Bumped on every use: a release timer only fires if nothing used it after.
    uses: Arc<AtomicU64>,
    idle: Duration,
}

impl<T> Default for Resident<T> {
    fn default() -> Self {
        Self::idle(IDLE)
    }
}

impl<T> Resident<T> {
    /// One let go `idle` after the last use.
    pub fn idle(idle: Duration) -> Self {
        Self {
            held: Arc::default(),
            uses: Arc::default(),
            idle,
        }
    }
}

impl<T: Send + 'static> Resident<T> {
    /// Runs `task` with the one held if it still `fits`, else with a new one. One that failed is not used again.
    pub fn with<R>(
        &self,
        fits: impl FnOnce(&mut T) -> bool,
        load: impl FnOnce() -> Result<T, PortError>,
        task: impl FnOnce(&mut T) -> Result<R, PortError>,
    ) -> Result<R, PortError> {
        let mut held = self.held.lock().unwrap();
        if !held.as_mut().is_some_and(fits) {
            // Before the next one loads: two are never in memory.
            held.take();
            *held = Some(load()?);
        }
        let result = task(held.as_mut().expect("loaded above"));
        if result.is_err() {
            held.take();
        }
        drop(held);
        self.release_later();
        result
    }

    /// It is loaded, or is being used.
    pub fn held(&self) -> bool {
        self.held.try_lock().map_or(true, |held| held.is_some())
    }

    /// Lets it go now, once nothing uses it.
    pub fn release(&self) {
        self.held.lock().unwrap().take();
    }

    fn release_later(&self) {
        let this_use = self.uses.fetch_add(1, Ordering::SeqCst) + 1;
        let (uses, held, idle) = (self.uses.clone(), self.held.clone(), self.idle);
        thread::spawn(move || {
            thread::sleep(idle);
            if uses.load(Ordering::SeqCst) == this_use {
                held.lock().unwrap().take();
            }
        });
    }
}
