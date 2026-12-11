//! RF-20, RF-21, RF-22: one sample every `SAMPLE_INTERVAL`, cleaned by the privacy rules, merged into events.

use std::sync::Arc;
use std::time::{Duration, SystemTime};

use uuid::Uuid;

use super::event::{Activity, ActivityEvent};
use super::rules::{self, Exclusions};
use crate::ports::PortError;
use crate::ports::activity::{
    ActivityStore, AddressBarReader, BrowserHistory, ForegroundWatcher, ForegroundWindow,
};

/// Like ActivityWatch's AFK watcher and `timelog-sync`'s address-bar poller.
pub const SAMPLE_INTERVAL: Duration = Duration::from_secs(5);
/// ActivityWatch's default AFK timeout (3 minutes), which TimeLog uses today.
pub const AFK_AFTER: Duration = Duration::from_secs(180);
/// A longer silence between samples (the PC slept, the module was off) is a gap, not time on the last window.
const MAX_GAP: Duration = Duration::from_secs(15);

pub struct Sources {
    pub watcher: Box<dyn ForegroundWatcher>,
    pub bar: Box<dyn AddressBarReader>,
    pub history: Box<dyn BrowserHistory>,
}

pub struct Tracker {
    sources: Sources,
    exclusions: Exclusions,
    store: Arc<dyn ActivityStore>,
    open: Option<ActivityEvent>,
    last: Option<SystemTime>,
    /// Each failing source is logged once, not every 5 seconds.
    warned: Vec<&'static str>,
}

impl Tracker {
    pub fn new(sources: Sources, exclusions: Exclusions, store: Arc<dyn ActivityStore>) -> Self {
        Self {
            sources,
            exclusions,
            store,
            open: None,
            last: None,
            warned: Vec::new(),
        }
    }

    /// Samples once. A sample reaches back to the previous one (or one interval after a gap): equal and
    /// continuous samples grow the open event, anything else starts a new one.
    pub fn tick(&mut self, now: SystemTime) {
        let observed = self.observe(now);
        let start = match self.last {
            Some(last) if now.duration_since(last).is_ok_and(|gap| gap <= MAX_GAP) => last,
            _ => now - SAMPLE_INTERVAL,
        };
        self.last = Some(now);
        let Some((activity, idle)) = observed else {
            self.open = None;
            return;
        };
        let mut start = start;
        if let Some(open) = self.open.as_mut().filter(|open| open.end == start) {
            let same = open.activity == activity;
            if same {
                open.end = now;
            } else if activity == Activity::Afk {
                // Away began at the last input: the window event still running gives those seconds back.
                start = (now - idle).clamp(open.start, start);
                open.end = start;
            }
            if same || activity == Activity::Afk {
                let open = open.clone();
                self.save(&open);
            }
            if same {
                return;
            }
        }
        let event = ActivityEvent {
            id: Uuid::new_v4(),
            start,
            end: now,
            activity,
        };
        self.save(&event);
        self.open = Some(event);
    }

    /// What to record now with the idle time, or None when nothing may be recorded (no window, a private
    /// window, an excluded app).
    fn observe(&mut self, now: SystemTime) -> Option<(Activity, Duration)> {
        let idle = self.sources.watcher.idle();
        let idle = self.ok("idle time", idle).unwrap_or_default();
        if idle >= AFK_AFTER {
            return Some((Activity::Afk, idle));
        }
        let window = self.sources.watcher.foreground();
        let window = self.ok("foreground window", window)??;
        if window.app.is_empty() || self.exclusions.matches(&window.app) {
            return None;
        }
        if !rules::is_browser(&window.app) {
            let activity = Activity::Window {
                title: rules::window_title(&window.app, &window.title),
                app: window.app,
                url: None,
            };
            return Some((activity, idle));
        }
        if rules::is_private(&window.title) {
            return None;
        }
        self.browser(window, now).map(|activity| (activity, idle))
    }

    /// The page in front: from the address bar, else from the browser's history by title. A page nothing places,
    /// or on an excluded host, keeps only the browser's time; a window whose privacy can't be read, nothing.
    fn browser(&mut self, window: ForegroundWindow, now: SystemTime) -> Option<Activity> {
        let bar = self.sources.bar.read(&window);
        // Chrome's incognito title doesn't say so; only UI Automation does. When it can't be read, the window may
        // be private, so it counts nowhere (RF-22).
        let bar = self.ok("address bar", bar)?;
        if bar.as_ref().is_some_and(|bar| bar.private) {
            return None;
        }
        let titles = rules::page_titles(&window.title);
        // (address, page title): the history gives the title it matched.
        let page = bar
            .filter(|bar| !bar.editing)
            .and_then(|bar| rules::normalize_address(&bar.text))
            .map(|url| (url, titles.first().unwrap_or(&window.title).clone()))
            .or_else(|| {
                titles.iter().find_map(|title| {
                    let url = self.sources.history.find(title, now)?;
                    Some((url, title.clone()))
                })
            });
        let (title, url) = match page.and_then(|(url, title)| Some((rules::page_of(&url)?, title)))
        {
            Some(((host, _), _)) if self.exclusions.matches(&host) => (String::new(), None),
            Some(((_, address), title)) => {
                (rules::printable(&title, rules::MAX_TITLE), Some(address))
            }
            None => (String::new(), None),
        };
        Some(Activity::Window {
            app: window.app,
            title,
            url,
        })
    }

    fn save(&mut self, event: &ActivityEvent) {
        let saved = self.store.save(event);
        self.ok("store", saved);
    }

    fn ok<T>(&mut self, source: &'static str, result: Result<T, PortError>) -> Option<T> {
        result
            .map_err(|error| {
                if !self.warned.contains(&source) {
                    self.warned.push(source);
                    log::warn!("TimeLog: {source} failed (logged once): {error}");
                }
            })
            .ok()
    }
}
