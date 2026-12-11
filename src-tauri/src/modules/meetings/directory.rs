//! The meetings' people, labels tree and types, as Meeting Transcriber's Settings › People and Labels
//! show them (RF-33): what is listed and why a change is refused.

use serde::Serialize;
use uuid::Uuid;

/// Labels go three levels deep: a root is at depth 0.
pub const MAX_DEPTH: usize = 2;

/// Somebody named in "Who is who" or added in Settings.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Person {
    pub id: Uuid,
    pub name: String,
    /// The microphone's voice: never deleted, only renamed.
    pub me: bool,
    /// Meetings where one of the voices is this person.
    pub meetings: u32,
    /// Label paths set by hand (`person_labels`), deepest only.
    pub labels: Vec<String>,
    /// Label paths of the meetings they spoke in, not stored and not set by hand; none for me, who
    /// speaks in every meeting.
    pub learned: Vec<String>,
}

/// A label of the tree, parents before their children.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LabelNode {
    pub id: Uuid,
    pub parent_id: Option<Uuid>,
    pub name: String,
    /// `techsed/corresur`.
    pub path: String,
    pub depth: usize,
    /// Active meetings with this label or one inside it.
    pub meetings: u32,
    /// Labels inside it, at any depth.
    pub inside: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MeetingType {
    pub id: Uuid,
    pub name: String,
    pub meetings: u32,
}

/// Reaches the UI as `{ code, detail }`, so it can say why.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum DirectoryError {
    /// Another one in the same place is already called that (case ignored).
    #[error("there is already one called {0}")]
    NameTaken(String),
    #[error("labels go three levels deep at most")]
    TooDeep,
    #[error("a label can't go inside itself")]
    InsideItself,
    /// The microphone's voice is named after me: renamed, never deleted.
    #[error("the microphone's voice is named after you: rename it instead")]
    IsMe,
    #[error("{0}")]
    Failed(String),
}

/// What the transcript calls the unnamed microphone, in both languages, and what it called it before ("you", "tú")
/// (R4-12): only the mic's voice can be called that, and a person called that with nobody else marked "me" is me
/// (R5-22).
pub fn names_the_mic(name: &str) -> bool {
    ["me", "yo", "you", "tú", "tu"].contains(&name.trim().to_lowercase().as_str())
}

/// A name as kept: trimmed, without a leading `#`, and with no `/` (it separates a label's path).
pub fn clean(name: &str) -> String {
    name.trim()
        .trim_start_matches('#')
        .replace('/', "-")
        .trim()
        .to_string()
}

/// Of these paths, the ones nothing else in the list sits inside: `a/b` stands for `a` too.
pub fn deepest(paths: &[String]) -> Vec<String> {
    let mut kept: Vec<String> = paths
        .iter()
        .filter(|p| {
            !paths
                .iter()
                .any(|other| other.len() > p.len() && other.starts_with(&format!("{p}/")))
        })
        .cloned()
        .collect();
    kept.sort_by_key(|p| p.to_lowercase());
    kept.dedup();
    kept
}
