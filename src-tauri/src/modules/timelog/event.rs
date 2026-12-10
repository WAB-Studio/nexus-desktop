use std::time::SystemTime;

use uuid::Uuid;

/// What the person was doing, already cleaned by the privacy rules: nothing private or excluded gets here.
#[derive(Debug, Clone, PartialEq)]
pub enum Activity {
    /// No keyboard or mouse for `AFK_AFTER` or longer.
    Afk,
    /// The foreground window. In a browser, `title` is the page title and `url` the page without query or
    /// fragment; both are empty when the page could not be placed or its host is excluded.
    Window {
        app: String,
        title: String,
        url: Option<String>,
    },
}

/// A run of equal samples. The open event keeps its `id` while it grows, so the store replaces it in place.
#[derive(Debug, Clone, PartialEq)]
pub struct ActivityEvent {
    pub id: Uuid,
    pub start: SystemTime,
    pub end: SystemTime,
    pub activity: Activity,
}

/// A studyAid sitting on one course (RF-45): only its course and its time, never what was studied. It labels time
/// the tracker already has (studyAid's window), so TimeLog never adds it to a total.
#[derive(Debug, Clone, PartialEq)]
pub struct StudySession {
    /// studyAid's id; the same while the session grows, so recording it again replaces it.
    pub id: String,
    pub course: String,
    pub start: SystemTime,
    pub end: SystemTime,
    /// Active seconds, as studyAid counted them.
    pub seconds: u64,
}
