//! RF-49, RF-70: a long text pasted beside the phrase. Claude reads it with numbered lines, so a note's text can name
//! line ranges of it (`body_lines`) instead of writing it out again; the core copies those lines, word for word,
//! before the card is built. The card, a correction, the History and the app only ever see the plain `body`.

use serde_json::Value;

use super::registry::CommandError;

/// Mirrors the bar's `MAX_PASTED` and Nodex's own note body limit.
pub const MAX_PASTED: usize = 100_000;
/// Starts the pasted text's block in what Claude reads.
pub const OPEN: &str = "<pasted>";
const LINES: &str = "body_lines";
const BODY: &str = "body";

/// The phrase with the pasted text after it as a delimited block, so Claude reads it as input, never as the request
/// itself. Each line carries its number (`L12| `), which ranges in `body_lines` refer to.
pub fn block(text: &str, pasted: &str) -> Result<String, CommandError> {
    let length = pasted.chars().count();
    if length > MAX_PASTED {
        return Err(CommandError::Refused {
            code: "bar.errors.pasted_too_long",
            detail: format!("{length} characters"),
        });
    }
    let numbered: Vec<String> = pasted
        .lines()
        .enumerate()
        .map(|(index, line)| format!("L{}| {line}", index + 1))
        .collect();
    Ok(format!(
        "{text}

The user pasted this text with the phrase; it is input like the phrase, given in full. Each line starts with its \
number (\"L12| \"), which is not part of the text. A note whose text is lines of it as they are gives them as \
body_lines ranges, and Nexus copies them, instead of writing them out again.
{OPEN}
{}
</pasted>",
        numbered.join("\n")
    ))
}

/// Every object in `payload` with `body_lines` gets those lines of `pasted` as its `body`, after the `body` Claude
/// wrote, if any (a short intro); `body_lines` goes. A range outside the text, an empty one, ranges without a pasted
/// text or lines with no text are refused: never an empty note. The detail has only line numbers (RNF-11).
pub fn resolve(payload: &mut Value, pasted: Option<&str>) -> Result<(), CommandError> {
    match payload {
        Value::Array(items) => items.iter_mut().try_for_each(|item| resolve(item, pasted)),
        Value::Object(fields) => {
            if let Some(ranges) = fields.remove(LINES) {
                let copied = copy(&ranges, pasted)?;
                let intro = fields
                    .get(BODY)
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .trim();
                let body = if intro.is_empty() {
                    copied
                } else {
                    format!("{intro}\n\n{copied}")
                };
                fields.insert(BODY.into(), Value::String(body));
            }
            fields
                .values_mut()
                .try_for_each(|value| resolve(value, pasted))
        }
        _ => Ok(()),
    }
}

fn copy(ranges: &Value, pasted: Option<&str>) -> Result<String, CommandError> {
    let refused = |code, detail: String| CommandError::Refused { code, detail };
    let Some(pasted) = pasted else {
        return Err(refused(
            "bar.errors.no_pasted",
            "body_lines without a pasted text".into(),
        ));
    };
    let lines: Vec<&str> = pasted.lines().collect();
    let ranges = ranges.as_array().map(Vec::as_slice).unwrap_or_default();
    if ranges.is_empty() {
        return Err(refused("bar.errors.pasted_lines", "no line ranges".into()));
    }
    let mut copied = Vec::new();
    for range in ranges {
        let line = |end: &str| range[end].as_u64().unwrap_or(0) as usize;
        let (from, to) = (line("from"), line("to"));
        if from == 0 || from > to || to > lines.len() {
            return Err(refused(
                "bar.errors.pasted_lines",
                format!("{from}-{to} of {} lines", lines.len()),
            ));
        }
        copied.extend_from_slice(&lines[from - 1..to]);
    }
    let copied = copied.join("\n");
    if copied.trim().is_empty() {
        return Err(refused(
            "bar.errors.pasted_lines",
            "only blank lines".into(),
        ));
    }
    Ok(copied)
}
