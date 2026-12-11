//! RF-32, RF-33: Claude reads the numbered turns and answers in Meeting Transcriber's extraction shape:
//! an abstract, a title, the summary, and the decisions, actions and open questions, each citing the
//! turn it rests on. A citation is checked against the turns: one naming no turn is dropped, and its
//! times and voice are taken from the turn itself; what was mended is kept with the run, for the detail.

use serde_json::{Value, json};

use super::artifacts::hex;
use super::model::{Evidence, Extraction, ExtractionRun, Mend, Turn};
use super::transcript::clock;
use crate::ports::PortError;
use crate::ports::extractor::Extractor;

/// `extraction_runs.prompt_version`: changes when the instructions or the shape change.
pub const PROMPT_VERSION: &str = "nexus-5";

/// Meeting Transcriber's extraction instructions (its version 3, owner's choice), worded for how Nexus hands the
/// turns over and for Nexus's own fields: the user's channel, turns maybe from another meeting, and labels.
///
/// The example's summary has no paragraph breaks: written there as `\n` inside a JSON string, Claude copied the two
/// characters into its answers (nexus-4) instead of breaking the paragraph.
const INSTRUCTIONS: &str = r#"You are given one meeting's transcript as numbered turns: `#ordinal [hh:mm:ss] speaker_label (start_ms-end_ms): text`. `ch1:speaker_0` is the user (the microphone); `ch0:speaker_N` are the other voices. A turn ending in (?) may have been said in another meeting held at the same time, and the existing labels come before the transcript. You have no tools.

Answer with one JSON object in the shape you are given.

- Write the abstract, the title, the summary and every statement in the language the meeting was held in.
- abstract is one or two sentences saying what the meeting was for.
- title is a short name for the meeting, a few words, the way a person would label it in a list.
- The summary, together with the decisions, actions and open questions, is everything that mattered in the meeting, and a person reads them instead of the transcript. The summary is plain prose in paragraphs separated by an empty line, with no Markdown: the context and purpose of the meeting, what was discussed topic by topic with the points and arguments made, and the risks raised. It never repeats a decision, an action or an open question: those are only in their own lists.
- Name everything as it was said: projects, organizations, products, figures, amounts, dates and deadlines. Never write "the project" or "the client" where the meeting said its name.
- The user reads these notes: write the user (ch1:speaker_0) in the first person singular, "I" in English and "yo" in Spanish, with the verbs to match, never as ch1:speaker_0. Refer to every other person who spoke only by their speaker_label exactly as the turns write it (for example ch0:speaker_1), never by a name: the name a person puts on that voice replaces it.
- A decision's statement says what was decided and the reason given for it. An action's statement says who takes it and what they do; its due_date is the date said for it as YYYY-MM-DD, or empty.
- Say only what the meeting said: no advice, no guesses, nothing from outside the transcript.
- Every decision, action and open question cites the one turn it was said in: that turn's ordinal, its start_ms, an end_ms no earlier than start_ms (it may be where the quote ends inside the turn) and its speaker_label exactly as the turns give them, and quoted_text copied word for word from that turn's text.
- Leave out anything you cannot cite that way. A statement no turn says does not belong in the answer.
- labels holds the meeting's one place in the projects tree, its main classification, as a nested path `project/subproject` (at most three levels): one path at most. Reuse an existing label whenever it fits; only what clearly fits, none when nothing does. It is not a list of topics or meeting types.

For example:

{
  "abstract": "El equipo revisó el lanzamiento de la campaña y quién sigue cada frente.",
  "title": "Lanzamiento de la campaña",
  "summary": "Se revisó el estado de la campaña de otoño de Acme antes del lanzamiento. Sobre la fecha, yo quería llegar antes que la competencia, y ch0:speaker_0 advirtió que el diseño del correo aún no está aprobado. Sobre la publicidad paga se habló de 5.000 euros para anuncios. Si el diseño no se aprueba el jueves, el lanzamiento se retrasa.",
  "decisions": [
    {
      "statement": "Lanzar la campaña el viernes, para llegar antes que la competencia.",
      "evidence": { "utterance_ordinal": 3, "start_ms": 61200, "end_ms": 63500, "speaker_label": "ch1:speaker_0", "quoted_text": "Lanzamos la campaña el viernes." }
    }
  ],
  "actions": [
    {
      "statement": "ch0:speaker_0 manda el primer correo de la campaña.",
      "due_date": "2026-10-02",
      "evidence": { "utterance_ordinal": 7, "start_ms": 150400, "end_ms": 153800, "speaker_label": "ch0:speaker_0", "quoted_text": "Yo mando el primer correo el jueves que viene." }
    }
  ],
  "open_questions": [
    {
      "question": "¿Con qué presupuesto se paga la publicidad?",
      "evidence": { "utterance_ordinal": 9, "start_ms": 188000, "end_ms": 190200, "speaker_label": "ch1:speaker_0", "quoted_text": "Todavía no sé con qué presupuesto pagamos la publicidad." }
    }
  ],
  "labels": ["acme/campaña-otoño"]
}"#;

/// Paragraph breaks written as the two characters `\n` (as nexus-4 summaries came) made real ones.
pub fn paragraphs(text: &str) -> String {
    text.replace("\\n", "\n")
}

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

/// MT's `ExtractionCondition`s: an answer that isn't in the shape of a summary (refused), and the ones Nexus
/// mends instead of refusing.
pub const NOT_THE_SCHEMA: &str = "not_the_schema";
const NO_SUCH_TURN: &str = "no_such_turn";
const NOT_THE_TURN_CITED: &str = "not_the_turn_cited";
const QUOTE_NOT_IN_THE_TURN: &str = "quote_not_in_the_turn";

/// Why Claude's answer didn't parse, without serde's message: it quotes the answer (what was said, names, amounts),
/// and it is logged (RNF-11).
pub fn shape_error(e: &serde_json::Error) -> String {
    let message = e.to_string();
    // `invalid type: string "<what was said>", expected u32`: only what was expected stays.
    match message.rsplit_once(", expected ") {
        Some((_, expected)) => format!("{:?}: expected {expected}", e.classify()),
        None => message,
    }
}

/// An answer that can't be read comes back refused with its run, for the detail to say why. `labels`: the
/// existing ones to reuse, or `None` when the person turned "Suggest labels" off: none are put on the meeting.
pub async fn extract_checked(
    turns: &[Turn],
    labels: Option<&[String]>,
    extractor: &dyn Extractor,
) -> Result<(ExtractionRun, Result<Extraction, serde_json::Error>), PortError> {
    let text = format!(
        "Existing labels: {}\n\nTranscript:\n{}",
        labels.unwrap_or_default().join(", "),
        render(turns)
    );
    let answer = extractor.extract(INSTRUCTIONS, &text, &schema()).await?;
    let mut run = ExtractionRun {
        model: None,
        prompt_version: PROMPT_VERSION,
        input_hash: hex(text.as_bytes()),
        mended: Vec::new(),
    };
    let mut extraction: Extraction = match serde_json::from_value(answer) {
        Ok(extraction) => extraction,
        Err(e) => return Ok((run, Err(e))),
    };
    extraction.summary = paragraphs(&extraction.summary);
    if labels.is_none() {
        extraction.labels.clear();
    }
    // A meeting has one place in the labels tree: the first one Claude gave.
    extraction.labels.truncate(1);
    let mut counts = [0u32; 3];
    let mut cited = |evidence: &mut Evidence| {
        let mend = cite(turns, evidence);
        for (count, happened) in counts
            .iter_mut()
            .zip([mend.dropped, mend.moved, mend.requoted])
        {
            *count += u32::from(happened);
        }
        !mend.dropped
    };
    extraction.decisions.retain_mut(|d| cited(&mut d.evidence));
    extraction.actions.retain_mut(|a| cited(&mut a.evidence));
    extraction
        .open_questions
        .retain_mut(|q| cited(&mut q.evidence));
    run.mended = [NO_SUCH_TURN, NOT_THE_TURN_CITED, QUOTE_NOT_IN_THE_TURN]
        .into_iter()
        .zip(counts)
        .filter(|(_, count)| *count > 0)
        .map(|(condition, count)| Mend {
            condition: condition.into(),
            count,
        })
        .collect();
    for action in &mut extraction.actions {
        action.due_date = action.due_date.take().filter(|d| !d.trim().is_empty());
    }
    Ok((run, Ok(extraction)))
}

/// What `cite` changed in one citation.
#[derive(Default)]
struct Mended {
    /// It names no turn: the item is left out.
    dropped: bool,
    /// Its times or voice weren't the turn's.
    moved: bool,
    /// Its quote isn't in the turn.
    requoted: bool,
}

/// Keeps a citation of a turn that exists, with that turn's times and voice. A quote that isn't in the
/// turn becomes the turn's own text, so what is shown was really said there.
fn cite(turns: &[Turn], evidence: &mut Evidence) -> Mended {
    let Some(turn) = turns
        .iter()
        .find(|t| t.ordinal == evidence.utterance_ordinal)
    else {
        return Mended {
            dropped: true,
            ..Mended::default()
        };
    };
    let moved = evidence.start_ms != turn.start_ms
        || evidence.end_ms != turn.end_ms
        || evidence.speaker_label != turn.speaker_label;
    evidence.start_ms = turn.start_ms;
    evidence.end_ms = turn.end_ms;
    evidence.speaker_label = turn.speaker_label.clone();
    let quote = evidence.quoted_text.trim().to_lowercase();
    let requoted = quote.is_empty() || !turn.text.to_lowercase().contains(&quote);
    if requoted {
        evidence.quoted_text = turn.text.clone();
    }
    Mended {
        dropped: false,
        moved,
        requoted,
    }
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
