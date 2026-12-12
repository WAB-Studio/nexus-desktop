use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::SystemTime;

use super::rules::Exclusions;
use super::tracker::{SAMPLE_INTERVAL, Sources, Tracker};
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

type MakeSources = dyn Fn() -> Result<Sources, PortError> + Send + Sync;
type LoadExclusions = dyn Fn() -> Exclusions + Send + Sync;

/// Runs the tracker on its own thread while the TimeLog module is on (`runtime` follows the switch).
pub struct TrackerService {
    make_sources: Arc<MakeSources>,
    exclusions: Arc<LoadExclusions>,
    store: Arc<dyn ActivityStore>,
    running: Mutex<Option<(Sender<()>, JoinHandle<()>)>>,
}

impl TrackerService {
    /// `make_sources` runs on the tracker's thread. The exclusion list is read again on every `start`, so an
    /// edit to the rules file applies when the module is turned back on.
    pub fn new(
        make_sources: Arc<MakeSources>,
        exclusions: Arc<LoadExclusions>,
        store: Arc<dyn ActivityStore>,
    ) -> Self {
        Self {
            make_sources,
            exclusions,
            store,
            running: Mutex::new(None),
        }
    }

    pub fn start(&self) {
        let mut running = self.running.lock().unwrap();
        // A thread that ended (its OS sources failed) is started again, not taken for a running tracker.
        if running
            .as_ref()
            .is_some_and(|(_, thread)| !thread.is_finished())
        {
            return;
        }
        let (stop, stopped) = mpsc::channel();
        let (make_sources, store) = (self.make_sources.clone(), self.store.clone());
        let exclusions = (self.exclusions)();
        let thread = std::thread::spawn(move || {
            let sources = match make_sources() {
                Ok(sources) => sources,
                Err(error) => return log::warn!("TimeLog tracker did not start: {error}"),
            };
            let mut tracker = Tracker::new(sources, exclusions, store);
            log::info!("TimeLog: tracker started");
            loop {
                tracker.tick(SystemTime::now());
                if stopped.recv_timeout(SAMPLE_INTERVAL) != Err(RecvTimeoutError::Timeout) {
                    break;
                }
            }
            log::info!("TimeLog: tracker stopped");
        });
        *running = Some((stop, thread));
    }

    /// Started, and its thread still alive (it ends at once if the OS sources can't be made).
    pub fn running(&self) -> bool {
        let running = self.running.lock().unwrap();
        running
            .as_ref()
            .is_some_and(|(_, thread)| !thread.is_finished())
    }

    pub fn stop(&self) {
        if let Some((stop, thread)) = self.running.lock().unwrap().take() {
            // Fails only when the thread already ended, which is what is asked.
            let _ = stop.send(());
            if thread.join().is_err() {
                log::warn!("TimeLog: the tracker's thread panicked");
            }
        }
    }
}
