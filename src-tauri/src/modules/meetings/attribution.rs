//! RF-29: with several meetings at once the microphone was recorded in all of them. Claude reads
//! what the others said in each meeting and decides where each of the user's lines was said; the
//! ones it can't tell are kept and marked doubtful, so their decisions are flagged for review. Each
//! meeting is asked about its own copy of the mic, so the verdicts are then reconciled across the
//! group: a line is never lost everywhere nor kept twice.

use std::path::Path;

use serde::Deserialize;
use serde_json::{Value, json};

use super::manifest::{self, Manifest};
use super::model::ME;
use super::recorder::Channel;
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

pub struct Meeting<'a> {
    pub manifest: &'a Manifest,
    pub dir: &'a Path,
    pub app: &'a [Utterance],
    pub mic: &'a [Utterance],
    /// Already transcribed: only read. The user's lines it kept, on its clock.
    pub kept: Option<Vec<(u64, u64)>>,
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

/// A meeting's lines with Claude's verdict on each contested one.
struct Judged {
    lines: Vec<Line>,
    places: Vec<Option<Place>>,
}

/// Each meeting's transcript lines, without the user's lines said in another meeting; `None` for the
/// meetings already transcribed.
pub async fn group(
    meetings: &[Meeting<'_>],
    extractor: &dyn Extractor,
) -> Result<Vec<Option<Vec<Line>>>, PortError> {
    let mut judged = Vec::with_capacity(meetings.len());
    for (i, this) in meetings.iter().enumerate() {
        if this.kept.is_some() {
            judged.push(None);
            continue;
        }
        let others: Vec<&Meeting> = (0..meetings.len())
            .filter(|&j| j != i)
            .map(|j| &meetings[j])
            .collect();
        judged.push(Some(judge(this, &others, extractor).await?));
    }
    reconcile(meetings, &mut judged);
    Ok(judged
        .into_iter()
        .map(|judged| {
            judged.map(|Judged { lines, places }| {
                lines
                    .into_iter()
                    .zip(places)
                    .filter_map(|(mut line, place)| match place {
                        Some(Place::Elsewhere) => None,
                        Some(Place::Doubtful) => {
                            line.doubtful = true;
                            Some(line)
                        }
                        _ => Some(line),
                    })
                    .collect()
            })
        })
        .collect())
}

async fn judge(
    this: &Meeting<'_>,
    others: &[&Meeting<'_>],
    extractor: &dyn Extractor,
) -> Result<Judged, PortError> {
    let lines = transcript::lines(this.app, this.mic);
    let mut places = vec![None; lines.len()];
    let start = this.manifest.started_at_ms;
    // A recording's audio leaves its pauses and sleeps out: every line is placed on the wall clock, since `start`.
    let elsewhere_too = |line: &Line| {
        let at = start + manifest::wall_offset(this.manifest, line.start_ms);
        others.iter().any(|o| {
            let end = o.manifest.ended_at_ms.unwrap_or(u64::MAX);
            (o.manifest.started_at_ms..end).contains(&at)
        })
    };
    let contested: Vec<usize> = (0..lines.len())
        .filter(|&i| lines[i].speaker == ME && elsewhere_too(&lines[i]))
        .collect();
    if contested.is_empty() {
        return Ok(Judged { lines, places });
    }

    let theirs: Vec<Line> = lines
        .iter()
        .filter(|l| l.speaker != ME)
        .filter_map(|l| on_clock(l, this.manifest, start))
        .collect();
    let mut text = format!(
        "This meeting ({}):\n{}",
        describe(this.manifest),
        transcript::render(&theirs)
    );
    for (n, other) in others.iter().enumerate() {
        let shifted: Vec<Line> = transcript::lines(other.app, &[])
            .iter()
            .filter_map(|line| on_clock(line, other.manifest, start))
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
        let line = on_clock(&lines[i], this.manifest, start).unwrap_or_else(|| lines[i].clone());
        text += &format!("#{i} {}", transcript::render(&[line]));
    }

    let answer = extractor.extract(INSTRUCTIONS, &text, &schema()).await?;
    let verdicts: Verdicts = serde_json::from_value(answer)
        .map_err(|e| PortError::Failed(super::summary::shape_error(&e)))?;
    for &i in &contested {
        // A line Claude left out is doubtful too.
        let place = verdicts.lines.iter().find(|v| v.n == i).map(|v| v.place);
        places[i] = Some(place.unwrap_or(Place::Doubtful));
    }
    Ok(Judged { lines, places })
}

/// Each contested line and its copies in the other meetings: judged "here" in several, it stays only in the
/// meeting where it was heard best (loudest); "elsewhere" in all, it is kept as doubtful there. A meeting
/// already transcribed that kept it wins, as it can't change.
fn reconcile(meetings: &[Meeting<'_>], judged: &mut [Option<Judged>]) {
    // On the wall clock: a recording's audio leaves its pauses and sleeps out.
    let wall = |m: usize, audio_ms: u64| {
        let manifest = meetings[m].manifest;
        manifest.started_at_ms + manifest::wall_offset(manifest, audio_ms)
    };
    let span = |m: usize, line: &Line| (wall(m, line.start_ms), wall(m, line.end_ms));
    let overlap = |a: (u64, u64), b: (u64, u64)| a.0 < b.1 && b.0 < a.1;
    let mut seen: Vec<Vec<bool>> = judged
        .iter()
        .map(|j| vec![false; j.as_ref().map_or(0, |j| j.lines.len())])
        .collect();
    for i in 0..judged.len() {
        for k in 0..seen[i].len() {
            let Some(Judged { lines, places }) = &judged[i] else {
                break;
            };
            if seen[i][k] || places[k].is_none() {
                continue;
            }
            let at = span(i, &lines[k]);
            let mut copies = Vec::new();
            for (j, other) in judged.iter().enumerate() {
                let Some(other) = other else { continue };
                for (k2, line) in other.lines.iter().enumerate() {
                    let copy = (j, k2) == (i, k) || (j != i && !seen[j][k2]);
                    if copy && other.places[k2].is_some() && overlap(at, span(j, line)) {
                        copies.push((j, k2));
                    }
                }
            }
            let place = |(j, k2): (usize, usize)| judged[j].as_ref().and_then(|j| j.places[k2]);
            let heres: Vec<_> = copies
                .iter()
                .copied()
                .filter(|&c| place(c) == Some(Place::Here))
                .collect();
            let kept = meetings.iter().enumerate().any(|(m, meeting)| {
                meeting
                    .kept
                    .iter()
                    .flatten()
                    .any(|&(s, e)| overlap(at, (wall(m, s), wall(m, e))))
            });
            let loudest = |among: &[(usize, usize)]| {
                {
                    among.iter().copied().max_by(|&(a, ka), &(b, kb)| {
                        // Each copy's level over its own audio.
                        let level = |m: usize, k: usize| {
                            let line = &judged[m].as_ref().expect("a copy is judged").lines[k];
                            transcript::level(
                                meetings[m].dir,
                                Channel::Mic,
                                line.start_ms,
                                line.end_ms,
                            )
                        };
                        // Ties go to the first meeting.
                        level(a, ka).total_cmp(&level(b, kb)).then(b.cmp(&a))
                    })
                }
                .map(|(j, _)| j)
            };
            let verdicts: Vec<(usize, usize, Place)> = if kept {
                heres
                    .iter()
                    .map(|&(j, k2)| (j, k2, Place::Elsewhere))
                    .collect()
            } else if heres.len() > 1 {
                let best = loudest(&heres);
                heres
                    .iter()
                    .filter(|&&(j, _)| Some(j) != best)
                    .map(|&(j, k2)| (j, k2, Place::Elsewhere))
                    .collect()
            } else if heres.is_empty() && copies.iter().all(|&c| place(c) == Some(Place::Elsewhere))
            {
                let best = loudest(&copies);
                copies
                    .iter()
                    .filter(|&&(j, _)| Some(j) == best)
                    .map(|&(j, k2)| (j, k2, Place::Doubtful))
                    .collect()
            } else {
                Vec::new()
            };
            for (j, k2, verdict) in verdicts {
                if let Some(judged) = &mut judged[j] {
                    judged.places[k2] = Some(verdict);
                }
            }
            for (j, k2) in copies {
                seen[j][k2] = true;
            }
        }
    }
}

/// `line`, heard in the recording `m`, timed in wall-clock ms since `start`; `None` if said before it.
fn on_clock(line: &Line, m: &Manifest, start: u64) -> Option<Line> {
    let at = |ms: u64| (m.started_at_ms + manifest::wall_offset(m, ms)).checked_sub(start);
    let mut line = line.clone();
    (line.start_ms, line.end_ms) = (at(line.start_ms)?, at(line.end_ms)?);
    Some(line)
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
