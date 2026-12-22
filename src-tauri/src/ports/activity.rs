//! TimeLog capture (RF-20, RF-21). Synchronous: the tracker runs on its own thread, which also creates the
//! OS adapters, because UI Automation objects belong to the thread that made them. Mac or Linux only swap
//! the adapters of these traits (RNF-15).

use std::collections::BTreeMap;
use std::time::{Duration, SystemTime};

use chrono::NaiveDate;

use super::PortError;
use crate::modules::studyaid::goals::StudyGoals;
use crate::modules::timelog::event::{ActivityEvent, StudySession};

#[derive(Debug, Clone, PartialEq)]
pub struct ForegroundWindow {
    /// The system's window handle, passed back to `AddressBarReader`.
    pub handle: isize,
    /// Process name, e.g. `chrome.exe`.
    pub app: String,
    pub title: String,
}

pub trait ForegroundWatcher {
    fn foreground(&self) -> Result<Option<ForegroundWindow>, PortError>;
    /// Time since the last keyboard or mouse input.
    fn idle(&self) -> Result<Duration, PortError>;
}

#[derive(Debug, Clone, PartialEq)]
pub struct AddressBar {
    /// What the bar shows, as is (it may lack the scheme).
    pub text: String,
    /// The bar has the keyboard focus: the text may be something being typed, not the page.
    pub editing: bool,
    /// The window is private (incognito, InPrivate…), even when its title doesn't say so.
    pub private: bool,
}

pub trait AddressBarReader {
    /// None when the window has no readable address bar.
    fn read(&self, window: &ForegroundWindow) -> Result<Option<AddressBar>, PortError>;
}

/// The browsers' own history, used when the address bar can't be read (RF-21).
pub trait BrowserHistory {
    /// The address of the page titled `page_title` visited closest to `at`, if any was visited shortly before.
    fn find(&self, page_title: &str, at: SystemTime) -> Option<String>;
}

/// Where TimeLog events are kept, and which days already reached TimeLog (RF-23).
pub trait ActivityStore: Send + Sync {
    /// Inserts the event or replaces the one with the same `id` (the open event grows on every sample).
    fn save(&self, event: &ActivityEvent) -> Result<(), PortError>;
    /// Events overlapping `[from, to)`, oldest first.
    fn between(&self, from: SystemTime, to: SystemTime) -> Result<Vec<ActivityEvent>, PortError>;
    /// When each day from `first` on was last uploaded.
    fn uploads_since(&self, first: NaiveDate)
    -> Result<BTreeMap<NaiveDate, SystemTime>, PortError>;
    /// `days` were uploaded with every event saved up to `at`.
    fn mark_uploaded(&self, days: &[NaiveDate], at: SystemTime) -> Result<(), PortError>;
    fn last_upload(&self) -> Result<Option<SystemTime>, PortError>;
    /// Inserts each session or replaces the one with its id (RF-45); one already sent stays as it was. Returns how
    /// many changed.
    fn save_study(&self, sessions: &[StudySession]) -> Result<usize, PortError>;
    /// Finished sessions TimeLog hasn't taken yet, oldest first.
    fn unsent_study(&self) -> Result<Vec<StudySession>, PortError>;
    fn mark_study_sent(&self, id: &str) -> Result<(), PortError>;
    /// When the last session ended.
    fn last_study(&self) -> Result<Option<SystemTime>, PortError>;
    /// Active seconds of the sessions that started at or after `from`.
    fn study_seconds_since(&self, from: SystemTime) -> Result<u64, PortError>;
    /// RF-60: what studyAid said of the week when it was last read; it replaces the one kept.
    fn save_study_goals(&self, goals: &StudyGoals) -> Result<(), PortError>;
    fn study_goals(&self) -> Result<Option<StudyGoals>, PortError>;
    /// They were another account's.
    fn forget_study_goals(&self) -> Result<(), PortError>;
}
