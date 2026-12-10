//! Terminology corrections, as Meeting Transcriber applies them: a word Deepgram gets wrong and how it
//! is written, everywhere, under a label or in one meeting. Never written into the turns or the
//! summary: applied each time they are read, so removing a correction brings the original back.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::model::{Detail, Turn};

/// MT keeps labels at most three deep (depths 0 to 2).
const MAX_DEPTH: usize = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MatchMode {
    Exact,
    IgnoreCase,
}

/// Where a correction reaches. A label reaches the meetings under it and under its children.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Scope {
    Everywhere,
    Label {
        path: String,
    },
    Meeting {
        id: Uuid,
        /// For the list only; ignored when saving.
        #[serde(default)]
        title: Option<String>,
    },
}

/// One row of `terminology_corrections`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Correction {
    pub id: Uuid,
    pub wrong: String,
    pub right: String,
    pub match_mode: MatchMode,
    pub scope: Scope,
}

impl Correction {
    /// Whether it reaches a meeting with these label paths.
    pub fn reaches(&self, meeting: Uuid, labels: &[String]) -> bool {
        match &self.scope {
            Scope::Everywhere => true,
            Scope::Meeting { id, .. } => *id == meeting,
            Scope::Label { path } => labels
                .iter()
                .any(|l| l == path || l.starts_with(&format!("{path}/"))),
        }
    }

    /// The narrower scope wins a tie: the meeting, then the deepest label, then everywhere.
    fn place(&self) -> usize {
        match &self.scope {
            Scope::Meeting { .. } => 0,
            Scope::Label { path } => 1 + MAX_DEPTH.saturating_sub(path.matches('/').count()),
            Scope::Everywhere => usize::MAX,
        }
    }
}

/// The corrections that reach one meeting, in the order MT applies them: longest wrong text first,
/// then the narrowest scope.
pub fn for_meeting(all: &[Correction], meeting: Uuid, labels: &[String]) -> Vec<Correction> {
    let mut chosen: Vec<Correction> = all
        .iter()
        .filter(|c| !c.wrong.is_empty() && c.reaches(meeting, labels))
        .cloned()
        .collect();
    chosen.sort_by(|a, b| {
        let length = |c: &Correction| c.wrong.chars().count();
        length(b)
            .cmp(&length(a))
            .then(a.place().cmp(&b.place()))
            .then(a.wrong.cmp(&b.wrong))
            .then(a.id.cmp(&b.id))
    });
    chosen
}

/// `text` with every correction applied to whole words. What one correction wrote is not changed by
/// a later one.
pub fn apply(text: &str, corrections: &[Correction]) -> String {
    let mut chars: Vec<char> = text.chars().collect();
    // Ranges (start, end) already written by a correction.
    let mut written: Vec<(usize, usize)> = Vec::new();
    for correction in corrections {
        let wrong: Vec<char> = correction.wrong.chars().collect();
        let right: Vec<char> = correction.right.chars().collect();
        let mut at = 0;
        while at + wrong.len() <= chars.len() {
            let end = at + wrong.len();
            let found = same(&chars[at..end], &wrong, correction.match_mode)
                && whole_word(&chars, at, end)
                && chars[at..end] != right[..]
                && !written.iter().any(|&(s, e)| at < e && s < end);
            if !found {
                at += 1;
                continue;
            }
            chars.splice(at..end, right.iter().copied());
            let shift = right.len() as isize - wrong.len() as isize;
            for range in written.iter_mut().filter(|(s, _)| *s >= end) {
                range.0 = (range.0 as isize + shift) as usize;
                range.1 = (range.1 as isize + shift) as usize;
            }
            written.push((at, at + right.len()));
            at += right.len().max(1);
        }
    }
    chars.into_iter().collect()
}

fn same(found: &[char], wrong: &[char], mode: MatchMode) -> bool {
    match mode {
        MatchMode::Exact => found == wrong,
        MatchMode::IgnoreCase => found
            .iter()
            .zip(wrong)
            .all(|(a, b)| a.to_lowercase().eq(b.to_lowercase())),
    }
}

fn word(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// A match is a whole word unless it starts or ends inside one ("Ana" is not in "Banana").
fn whole_word(chars: &[char], start: usize, end: usize) -> bool {
    let open = !word(chars[start]) || start == 0 || !word(chars[start - 1]);
    let close = !word(chars[end - 1]) || end == chars.len() || !word(chars[end]);
    open && close
}

/// How many times the correction finds its wrong text in `text`, as whole words: MT's card on the meeting.
pub fn times(text: &str, correction: &Correction) -> usize {
    let chars: Vec<char> = text.chars().collect();
    let wrong: Vec<char> = correction.wrong.chars().collect();
    if wrong.is_empty() || wrong.len() > chars.len() {
        return 0;
    }
    (0..=chars.len() - wrong.len())
        .filter(|&at| {
            let end = at + wrong.len();
            same(&chars[at..end], &wrong, correction.match_mode) && whole_word(&chars, at, end)
        })
        .count()
}

/// The detail as it is read: title, abstract, summary and items corrected.
pub fn correct_detail(detail: &mut Detail, all: &[Correction]) {
    let chosen = for_meeting(all, detail.listed.id, &detail.listed.labels);
    if chosen.is_empty() {
        return;
    }
    let fix = |text: &mut String| *text = apply(text, &chosen);
    let listed = &mut detail.listed;
    for text in [
        &mut listed.title,
        &mut listed.abstract_text,
        &mut detail.summary,
    ]
    .into_iter()
    .flatten()
    {
        fix(text);
    }
    for d in &mut detail.decisions {
        fix(&mut d.statement);
    }
    for a in &mut detail.actions {
        fix(&mut a.statement);
    }
    for q in &mut detail.open_questions {
        fix(&mut q.question);
    }
}

pub fn correct_turns(turns: &mut [Turn], chosen: &[Correction]) {
    for turn in turns {
        turn.text = apply(&turn.text, chosen);
    }
}
