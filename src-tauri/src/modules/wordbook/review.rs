//! RF-49: now and then the bar shows one WordBook word that is due, read with WordBook's `due_words` and graded
//! with its `grade_word` (shelf RL-101), so a few seconds keep the review going. Rarely: `Pacing` decides when.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use super::ID;
use crate::core::command::Command;
use crate::core::outbox::Outbox;
use crate::ports::PortError;

/// At most this many cards a day, at least `GAP_MS` apart: a reminder, never a chore.
const PER_DAY: usize = 3;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const GAP_MS: i64 = 2 * 60 * 60 * 1000;

/// WordBook's own four grades (`lib/review/schedule.ts`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Grade {
    Again,
    Hard,
    Good,
    Easy,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Sentence {
    pub text: String,
    pub translation: Option<String>,
}

/// One entry of `due_words`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DueWord {
    pub word: String,
    pub translation: Option<String>,
    pub sentence: Option<Sentence>,
}

/// When the bar last showed a card, in Unix ms; kept for the run.
#[derive(Default)]
pub struct Pacing(Mutex<Vec<i64>>);

impl Pacing {
    /// Whether a card may show at `now`; one that may is counted as shown.
    pub fn take(&self, now: i64) -> bool {
        let mut shown = self.0.lock().unwrap();
        shown.retain(|at| now - at < DAY_MS);
        let rested = shown.last().is_none_or(|last| now - last >= GAP_MS);
        if shown.len() >= PER_DAY || !rested {
            return false;
        }
        shown.push(now);
        true
    }

    /// No word was due after all: the turn isn't spent.
    pub fn give_back(&self, now: i64) {
        self.0.lock().unwrap().retain(|at| *at != now);
    }
}

/// The most overdue word, if any.
pub async fn next_due(outbox: &Outbox) -> Result<Option<DueWord>, PortError> {
    let connector = outbox
        .connector(ID)
        .ok_or_else(|| PortError::Unavailable("no WordBook connector".into()))?;
    let answer = connector.query("due_words", json!({ "limit": 1 })).await?;
    let words: Vec<DueWord> = serde_json::from_value(answer["words"].clone())
        .map_err(|e| PortError::Failed(format!("due_words: {e}")))?;
    Ok(words.into_iter().next())
}

/// Sends a grade through the outbox: the bar keeps one `id` per card, so a retry never grades twice.
pub async fn grade(
    outbox: &Outbox,
    id: Uuid,
    word: &str,
    grade: Grade,
) -> Result<Value, PortError> {
    let command = Command {
        id,
        module: ID.into(),
        action: "grade".into(),
        payload: json!({ "word": word, "grade": grade }),
    };
    Ok(outbox
        .confirm_answer(&command)
        .await?
        .unwrap_or(Value::Null))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_few_cards_a_day_hours_apart() {
        let pacing = Pacing::default();
        let hour = 60 * 60 * 1000;
        assert!(pacing.take(0));
        assert!(!pacing.take(hour), "too soon after the last one");
        assert!(pacing.take(2 * hour));
        pacing.give_back(2 * hour);
        assert!(pacing.take(2 * hour), "a turn with no word due isn't spent");
        assert!(pacing.take(4 * hour));
        assert!(!pacing.take(6 * hour), "three in a day at most");
        assert!(
            pacing.take(25 * hour),
            "the first ones count for a day only"
        );
    }
}
