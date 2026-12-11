//! RF-26: a field whose schema says `"x-quoted": true` (WordBook's sentence) holds only text the person gave in the
//! phrase, never words Claude wrote itself. One not found in the phrase is dropped, with the fields that only go
//! with it (`dependentRequired`), so the card keeps the rest.

use serde_json::Value;

use super::command::Draft;

/// `current`: the card being corrected; a value it already had stays.
pub fn drop_unquoted(draft: &mut Draft, schema: &Value, phrase: &str, current: Option<&Draft>) {
    let phrase = collapse(phrase);
    for (name, property) in schema["properties"].as_object().into_iter().flatten() {
        let payload = &draft.command.payload;
        let quoted = match payload.get(name) {
            None => continue,
            Some(value) => {
                property["x-quoted"] != true
                    || current.is_some_and(|c| c.command.payload.get(name) == Some(value))
                    || value
                        .as_str()
                        .is_some_and(|text| phrase.contains(&collapse(text)))
            }
        };
        if quoted {
            continue;
        }
        let with = schema["dependentRequired"][name].as_array();
        if let Some(fields) = draft.command.payload.as_object_mut() {
            fields.remove(name);
            for other in with.into_iter().flatten().filter_map(Value::as_str) {
                fields.remove(other);
            }
        }
    }
}

/// Blanks and line breaks as single spaces: the phrase may have reflowed the text the person read.
fn collapse(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}
