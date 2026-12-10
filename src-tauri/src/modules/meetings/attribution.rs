//! RF-29: with several meetings at once the microphone was recorded in all of them. Claude reads
//! what the others said in each meeting and decides where each of the user's lines was said; the
//! ones it can't tell are kept and marked doubtful, so their decisions are flagged for review.

use serde::Deserialize;
use serde_json::{Value, json};

use super::manifest::Manifest;
use super::model::ME;
use super::transcript::{self, Line};
use crate::ports::PortError;
use crate::ports::extractor::Extractor;
use crate::ports::transcription::Utterance;

const INSTRUCTIONS: &str = "The user was in several online meetings at the same time and their \
microphone was recorded in all of them. You get what the other people said in this meeting and in \
the others, on this meeting's clock, and the user's numbered microphone lines spoken while the \
others were running. For each numbered line, decide where the user said it: \"here\" (this \
meeting), \"elsewhere\" (another meeting) or \"doubtful\" when you can't tell. Go by what the user \
answers, who they answer and the topic. Answer every numbered line.";

#[derive(Clone)]
pub struct Meeting<'a> {
    pub manifest: &'a Manifest,
    pub app: &'a [Utterance],
    pub mic: &'a [Utterance],
}

#[derive(Deserialize)]
struct Verdicts {
    lines: Vec<Verdict>,
}

#[derive(Deserialize)]
struct Verdict {
    n: usize,
    place: Place,
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
enum Place {
    Here,
    Elsewhere,
    Doubtful,
}

/// This meeting's transcript lines, without the user's lines said in another meeting.
pub async fn lines(
    this: &Meeting<'_>,
    others: &[Meeting<'_>],
    extractor: &dyn Extractor,
) -> Result<Vec<Line>, PortError> {
    let mut lines = transcript::lines(this.app, this.mic);
    let start = this.manifest.started_at_ms;
    let elsewhere_too = |at_ms: u64| {
        others.iter().any(|o| {
            let end = o.manifest.ended_at_ms.unwrap_or(u64::MAX);
            (o.manifest.started_at_ms..end).contains(&(start + at_ms))
        })
    };
    let contested: Vec<usize> = (0..lines.len())
        .filter(|&i| lines[i].speaker == ME && elsewhere_too(lines[i].start_ms))
        .collect();
    if contested.is_empty() {
        return Ok(lines);
    }

    let theirs: Vec<Line> = lines.iter().filter(|l| l.speaker != ME).cloned().collect();
    let mut text = format!(
        "This meeting ({}):\n{}",
        describe(this.manifest),
        transcript::render(&theirs)
    );
    for (n, other) in others.iter().enumerate() {
        let shifted: Vec<Line> = transcript::lines(other.app, &[])
            .into_iter()
            .filter_map(|mut line| {
                let shift = |ms: u64| (other.manifest.started_at_ms + ms).checked_sub(start);
                (line.start_ms, line.end_ms) = (shift(line.start_ms)?, shift(line.end_ms)?);
                Some(line)
            })
            .collect();
        text += &format!(
            "\nOther meeting {} ({}):\n{}",
            n + 1,
            describe(other.manifest),
            transcript::render(&shifted)
        );
    }
    text += "\nThe user's microphone:\n";
    for &i in &contested {
        text += &format!("#{i} {}", transcript::render(&lines[i..=i]));
    }

    let answer = extractor.extract(INSTRUCTIONS, &text, &schema()).await?;
    let verdicts: Verdicts = serde_json::from_value(answer)
        .map_err(|e| PortError::Failed(super::summary::shape_error(&e)))?;
    let mut elsewhere = vec![false; lines.len()];
    for &i in &contested {
        // A line Claude left out is doubtful too.
        match verdicts.lines.iter().find(|v| v.n == i).map(|v| v.place) {
            Some(Place::Here) => {}
            Some(Place::Elsewhere) => elsewhere[i] = true,
            Some(Place::Doubtful) | None => lines[i].doubtful = true,
        }
    }
    let mut elsewhere = elsewhere.into_iter();
    lines.retain(|_| !elsewhere.next().unwrap_or(false));
    Ok(lines)
}

fn describe(manifest: &Manifest) -> String {
    let app = serde_json::to_value(manifest.app).expect("apps serialize as strings");
    format!(
        "{} \"{}\"",
        app.as_str().unwrap_or_default(),
        manifest.title
    )
}

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "lines": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "n": { "type": "integer" },
                        "place": { "enum": ["here", "elsewhere", "doubtful"] }
                    },
                    "required": ["n", "place"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["lines"],
        "additionalProperties": false
    })
}
