//! RF-32, RF-33: Claude reads the numbered turns and answers in Meeting Transcriber's extraction shape:
//! an abstract, a title, the summary, and the decisions, actions and open questions, each citing the
//! turn it rests on. A citation is checked against the turns: one naming no turn is dropped, and its
//! times and voice are taken from the turn itself.

use serde_json::{Value, json};

use super::artifacts::hex;
use super::model::{Evidence, Extraction, ExtractionRun, Turn};
use super::transcript::clock;
use crate::ports::PortError;
use crate::ports::extractor::Extractor;

/// `extraction_runs.prompt_version`: changes when the instructions or the shape change.
pub const PROMPT_VERSION: &str = "nexus-1";

const INSTRUCTIONS: &str = "You are given one meeting's transcript as numbered turns: `#ordinal \
[hh:mm:ss] speaker_label (start_ms-end_ms): text`. `ch1:speaker_0` is the user (the microphone); \
`ch0:speaker_N` are the other voices. A turn ending in (?) may have been said in another meeting held at \
the same time.
- Write everything in the language the meeting was held in.
- abstract: one sentence saying what the meeting was about.
- title: a short name for the meeting, a few words, the way a person would label it in a list.
- summary: one or two short paragraphs of plain prose: what the meeting was for and what was discussed. \
It never repeats a decision or an action.
- decisions: what was decided, as a statement, with the reason when one was given.
- actions: what someone committed to do, as a statement naming who when the meeting makes it clear; \
due_date as YYYY-MM-DD when a date was said, else empty.
- open_questions: what was asked or left open and not answered.
- Every decision, action and question carries evidence: the turn where it was said (utterance_ordinal, \
its start_ms, end_ms and speaker_label exactly as given) and quoted_text, words copied exactly from that turn.
- labels: the projects the meeting belongs to, as nested paths `project/subproject` (at most three \
levels). Reuse one of the existing labels whenever it fits; only what clearly fits, none when nothing does.
- Say only what the meeting said: no advice, no guesses, nothing from outside the transcript.";

/// The turns as Claude reads them.
pub fn render(turns: &[Turn]) -> String {
    turns
        .iter()
        .map(|t| {
            let doubt = if t.confidence == Some(0.0) {
                " (?)"
            } else {
                ""
            };
            format!(
                "#{} [{}] {} ({}-{}): {}{doubt}\n",
                t.ordinal,
                clock(t.start_ms),
                t.speaker_label,
                t.start_ms,
                t.end_ms,
                t.text
            )
        })
        .collect()
}

/// MT's `ExtractionCondition` for an answer that isn't in the shape of a summary.
pub const NOT_THE_SCHEMA: &str = "not_the_schema";

pub async fn extract(
    turns: &[Turn],
    labels: &[String],
    extractor: &dyn Extractor,
) -> Result<(ExtractionRun, Extraction), PortError> {
    let (run, read) = extract_checked(turns, labels, extractor).await?;
    read.map(|extraction| (run, extraction))
        .map_err(|e| PortError::Failed(e.to_string()))
}

/// Like `extract`, but an answer that can't be read comes back refused with its run, for the detail to say why.
pub async fn extract_checked(
    turns: &[Turn],
    labels: &[String],
    extractor: &dyn Extractor,
) -> Result<(ExtractionRun, Result<Extraction, serde_json::Error>), PortError> {
    let text = format!(
        "Existing labels: {}\n\nTranscript:\n{}",
        labels.join(", "),
        render(turns)
    );
    let answer = extractor.extract(INSTRUCTIONS, &text, &schema()).await?;
    let run = ExtractionRun {
        model: None,
        prompt_version: PROMPT_VERSION,
        input_hash: hex(text.as_bytes()),
    };
    let mut extraction: Extraction = match serde_json::from_value(answer) {
        Ok(extraction) => extraction,
        Err(e) => return Ok((run, Err(e))),
    };
    let cited = |evidence: &mut Evidence| cite(turns, evidence);
    extraction.decisions.retain_mut(|d| cited(&mut d.evidence));
    extraction.actions.retain_mut(|a| cited(&mut a.evidence));
    extraction
        .open_questions
        .retain_mut(|q| cited(&mut q.evidence));
    for action in &mut extraction.actions {
        action.due_date = action.due_date.take().filter(|d| !d.trim().is_empty());
    }
    Ok((run, Ok(extraction)))
}

/// Keeps a citation of a turn that exists, with that turn's times and voice. A quote that isn't in the
/// turn becomes the turn's own text, so what is shown was really said there.
fn cite(turns: &[Turn], evidence: &mut Evidence) -> bool {
    let Some(turn) = turns
        .iter()
        .find(|t| t.ordinal == evidence.utterance_ordinal)
    else {
        return false;
    };
    evidence.start_ms = turn.start_ms;
    evidence.end_ms = turn.end_ms;
    evidence.speaker_label = turn.speaker_label.clone();
    let quote = evidence.quoted_text.trim().to_lowercase();
    if quote.is_empty() || !turn.text.to_lowercase().contains(&quote) {
        evidence.quoted_text = turn.text.clone();
    }
    true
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
    let number = json!({ "type": "integer" });
    let evidence = object(json!({
        "utterance_ordinal": number,
        "start_ms": number,
        "end_ms": number,
        "speaker_label": text,
        "quoted_text": text
    }));
    let list = |item: Value| json!({ "type": "array", "items": item });
    object(json!({
        "abstract": text,
        "title": text,
        "summary": text,
        "decisions": list(object(json!({ "statement": text, "evidence": evidence }))),
        "actions": list(object(json!({ "statement": text, "due_date": text, "evidence": evidence }))),
        "open_questions": list(object(json!({ "question": text, "evidence": evidence }))),
        "labels": list(text)
    }))
}
