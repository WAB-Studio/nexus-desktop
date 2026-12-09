//! RF-26: what was selected becomes the bar's phrase for WordBook, with the sentence it was read in.

use unicode_segmentation::UnicodeSegmentation;

use crate::ports::selection::Selection;

/// WordBook keeps a sentence of 2 to 60 words.
const SENTENCE_WORDS: std::ops::RangeInclusive<usize> = 2..=60;

/// The phrase Claude gets for a selection; `None` when only blanks were selected. Claude fills the translations,
/// the definition and the sentence's translation; the sentence itself must stay as it was read.
pub fn phrase(selection: &Selection) -> Option<String> {
    let word = words(&selection.text)?;
    Some(match sentence(selection) {
        Some(sentence) => format!(
            "Look up \"{word}\" and save it. I read it in this sentence, which goes in `sentence` exactly as \
             written: \"{sentence}\""
        ),
        None => format!("Look up \"{word}\" and save it."),
    })
}

/// The sentence (or sentences, if the selection spans several) around the selection, by Unicode's sentence
/// boundaries; `None` without the text around it or outside what WordBook keeps.
pub fn sentence(selection: &Selection) -> Option<String> {
    if selection.before.is_empty() && selection.after.is_empty() {
        return None;
    }
    let text = format!("{}{}{}", selection.before, selection.text, selection.after);
    let (start, end) = (
        selection.before.len(),
        selection.before.len() + selection.text.len(),
    );
    let around: String = text
        .split_sentence_bound_indices()
        .filter(|(at, sentence)| at + sentence.len() > start && *at < end)
        .map(|(_, sentence)| sentence)
        .collect();
    words(&around).filter(|sentence| SENTENCE_WORDS.contains(&sentence.split(' ').count()))
}

/// The text with its blanks (line breaks included) collapsed to single spaces.
fn words(text: &str) -> Option<String> {
    let words = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!words.is_empty()).then_some(words)
}
