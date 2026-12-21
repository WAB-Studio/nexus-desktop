//! RF-75: Chrome tabs as audio sources. The Nexus extension's connection (`tab_link`) pushes a tab's samples into
//! its `Feed`; a recording's channel opens `AudioSource::Tab` and reads them as it reads any device. Every other
//! source goes to the capture underneath (WASAPI, or a test's fake).

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream, Device};

/// What the extension sends: mono 16-bit at 16 kHz, as the WASAPI streams.
pub const SAMPLE_RATE: u32 = 16_000;
/// As a WASAPI read: wait this long for samples, then return what came.
const READ: Duration = Duration::from_millis(30);
/// A tab nobody reads (its recording switched to another source) keeps only its last 10 s.
const KEPT: usize = 10 * SAMPLE_RATE as usize;

pub struct Tabs {
    inner: Arc<dyn AudioCapture>,
    feeds: Mutex<HashMap<u64, Arc<Feed>>>,
    next: AtomicU64,
}

#[derive(Default)]
struct Feed {
    samples: Mutex<VecDeque<i16>>,
    arrived: Condvar,
    /// The tab's connection ended: what is left is read, then the stream ends.
    ended: AtomicBool,
    /// The recording that read it stopped or switched away: the connection closes.
    released: AtomicBool,
}

impl Tabs {
    pub fn new(inner: Arc<dyn AudioCapture>) -> Arc<Self> {
        Arc::new(Self {
            inner,
            feeds: Mutex::default(),
            next: AtomicU64::new(1),
        })
    }

    /// A new tab connection: its source id and where its samples go.
    pub fn connect(self: &Arc<Self>) -> (u64, TabFeed) {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let feed = Arc::new(Feed::default());
        lock(&self.feeds).insert(id, feed.clone());
        let tabs = self.clone();
        (id, TabFeed { id, feed, tabs })
    }
}

impl AudioCapture for Tabs {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        let AudioSource::Tab(id) = source else {
            return self.inner.open(source);
        };
        let feed = lock(&self.feeds)
            .get(&id)
            .cloned()
            .ok_or_else(|| PortError::Failed("the tab is no longer connected".into()))?;
        feed.released.store(false, Ordering::Relaxed);
        Ok(Box::new(TabStream(feed)))
    }

    fn default_device(&self, microphone: bool) -> Option<Device> {
        self.inner.default_device(microphone)
    }
}

/// The connection's end of a tab. Dropping it ends the tab's stream.
pub struct TabFeed {
    id: u64,
    feed: Arc<Feed>,
    tabs: Arc<Tabs>,
}

impl TabFeed {
    pub fn push(&self, samples: &[i16]) {
        let mut kept = lock(&self.feed.samples);
        kept.extend(samples);
        let over = kept.len().saturating_sub(KEPT);
        kept.drain(..over);
        self.feed.arrived.notify_all();
    }

    /// The recording no longer reads this tab: it stopped, or hears another source now.
    pub fn released(&self) -> bool {
        self.feed.released.load(Ordering::Relaxed)
    }
}

impl Drop for TabFeed {
    fn drop(&mut self) {
        lock(&self.tabs.feeds).remove(&self.id);
        self.feed.ended.store(true, Ordering::Relaxed);
        self.feed.arrived.notify_all();
    }
}

struct TabStream(Arc<Feed>);

impl AudioStream for TabStream {
    fn sample_rate(&self) -> u32 {
        SAMPLE_RATE
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        let feed = &self.0;
        let samples = lock(&feed.samples);
        let (mut samples, _) = feed
            .arrived
            .wait_timeout_while(samples, READ, |s| {
                s.is_empty() && !feed.ended.load(Ordering::Relaxed)
            })
            .unwrap_or_else(PoisonError::into_inner);
        if samples.is_empty() && feed.ended.load(Ordering::Relaxed) {
            return Err(PortError::Failed("the tab stopped sending".into()));
        }
        Ok(samples.drain(..).collect())
    }
}

impl Drop for TabStream {
    fn drop(&mut self) {
        self.0.released.store(true, Ordering::Relaxed);
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
