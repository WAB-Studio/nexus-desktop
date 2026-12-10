//! RF-32, RF-33: Claude reads the final transcript and writes a short summary, the decisions (and
//! who said them), the tasks (who, what, when) and the meeting's nested #tags. Saved beside the
//! recording as `summary.json`, which also marks the meeting as processed.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::transcript::{self, Line};
use crate::ports::PortError;
use crate::ports::extractor::Extractor;

pub const FILE: &str = "summary.json";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Summary {
    /// `es` or `en`: the language the meeting was held in, which the note uses too.
    pub language: String,
    pub title: String,
    pub summary: String,
    pub decisions: Vec<Decision>,
    pub tasks: Vec<Task>,
    /// Nested paths without `#`: `project/subproject`.
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Decision {
    pub what: String,
    pub who: String,
    /// RF-29: rests on a doubtful line, or who said it is unclear.
    pub review: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Task {
    pub who: String,
    pub what: String,
    /// As said in the meeting; empty when no date was said.
    pub when: String,
}

/// Same structure as the app this replaces: labels are project paths, up to three levels deep.
const INSTRUCTIONS: &str = "You are given one meeting's transcript. Each line is `[time] speaker: \
text`; `me` is the user, `speaker N` are the other voices. A line ending in (?) may have been said \
in another meeting held at the same time.
- Write everything in the language the meeting was held in; `language` is its code, \"es\" or \"en\".
- title: a short name for the meeting, a few words, the way a person would label it in a list.
- summary: one or two short paragraphs of plain prose: what the meeting was for and what was \
discussed. It never repeats a decision or a task.
- decisions: what was decided and the reason given. who: who said it, as `me`, the speaker label, \
or the person's name when the meeting makes it clear. review: true when it rests on a line marked \
(?) or you are not sure who said it.
- tasks: who takes it, what they do, and when (the date or moment said, or empty).
- tags: the projects the meeting belongs to, as nested paths `project/subproject` (at most three \
levels, lowercase, words joined by '-'). Reuse one of the existing tags whenever it fits; only what \
clearly fits, none when nothing does.
- Say only what the meeting said: no advice, no guesses, nothing from outside the transcript.";

pub async fn summarize(
    lines: &[Line],
    existing_tags: &[String],
    extractor: &dyn Extractor,
) -> Result<Summary, PortError> {
    let text = format!(
        "Existing tags: {}\n\nTranscript:\n{}",
        existing_tags.join(", "),
        transcript::render(lines)
    );
    let answer = extractor.extract(INSTRUCTIONS, &text, &schema()).await?;
    serde_json::from_value(answer).map_err(|e| PortError::Failed(e.to_string()))
}

pub fn save(dir: &Path, summary: &Summary) -> Result<(), PortError> {
    let json = serde_json::to_vec_pretty(summary).expect("summaries always serialize");
    fs::write(dir.join(FILE), json).map_err(transcript::disk)
}

pub fn read(dir: &Path) -> Option<Summary> {
    serde_json::from_slice(&fs::read(dir.join(FILE)).ok()?).ok()
}

fn schema() -> Value {
    let text = json!({ "type": "string" });
    let object = |properties: Value| {
        let required: Vec<&String> = properties.as_object().unwrap().keys().collect();
        json!({
            "type": "object",
            "properties": properties,
            "required": required,
            "additionalProperties": false
        })
    };
    object(json!({
        "language": { "enum": ["es", "en"] },
        "title": text,
        "summary": text,
        "decisions": {
            "type": "array",
            "items": object(json!({ "what": text, "who": text, "review": { "type": "boolean" } }))
        },
        "tasks": {
            "type": "array",
            "items": object(json!({ "who": text, "what": text, "when": text }))
        },
        "tags": { "type": "array", "items": text }
    }))
}
