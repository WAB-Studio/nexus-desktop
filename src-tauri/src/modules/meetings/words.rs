//! RF-54: after a meeting is transcribed, a few English words or phrases the person may not know become WordBook
//! cards in the Inbox. A frequency heuristic offers the English sentences with uncommon words, Claude picks at most
//! `MAX_WORDS` and translates them, and the sentence on the card is always the transcript's own (RF-26): Claude
//! only names it by number, and a word not found in that sentence is dropped.

use std::collections::HashSet;
use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::{Value, json};
use unicode_segmentation::UnicodeSegmentation;
use uuid::Uuid;

use super::model::Turn;
use super::word_cards::WordCard;
use crate::ports::extractor::Extractor;
use crate::ports::{ModuleConnector, PortError};

pub const MAX_WORDS: usize = 5;
/// WordBook keeps a sentence of 2 to 60 words; shorter ones teach little.
const SENTENCE_WORDS: std::ops::RangeInclusive<usize> = 4..=60;
/// What Claude reads at most, so a long meeting costs no more than a short one.
const MAX_SENTENCES: usize = 40;

/// The most frequent English words: never offered.
static COMMON: LazyLock<HashSet<&'static str>> = LazyLock::new(|| {
    include_str!("common_words.txt")
        .split_whitespace()
        .collect()
});

/// Words that only English sentences are full of; Spanish ones share almost none of them.
const ENGLISH_MARKERS: &[&str] = &[
    "the", "and", "is", "are", "was", "were", "to", "of", "you", "we", "it", "that", "this",
    "with", "for", "have", "has", "be", "will", "can", "what", "they", "i", "my", "our", "your",
    "do", "don't", "it's", "i'm", "on", "in", "at", "so", "just", "but", "if", "would", "should",
    "there",
];

const INSTRUCTIONS: &str = "You are given English sentences said in a meeting, numbered, and some less common \
words found in them. The listener is a Spanish speaker learning English.
- Pick at most 5 English words or short expressions (phrasal verbs and idioms count) from these sentences that \
an intermediate learner probably doesn't know and that are worth learning. Fewer is fine; none when nothing fits. \
Never names of people, companies or products.
- word: its dictionary form (run, not ran; give up), up to 5 words.
- as_said: the word or expression exactly as it appears in the sentence.
- sentence: the number of the sentence it appears in.
- translations: its Spanish translations, the sense used in the sentence first; definition: one or two English \
sentences in that sense; sentence_translation: the Spanish translation of that sentence.";

#[derive(Deserialize)]
struct Picked {
    word: String,
    as_said: String,
    sentence: usize,
    translations: Vec<String>,
    definition: String,
    sentence_translation: String,
}

#[derive(Deserialize)]
struct Answer {
    words: Vec<Picked>,
}

/// The cards for one meeting: none when nothing English and uncommon was said. `wordbook` answers `get_word` to
/// leave out what the person already saved; a WordBook that can't be read leaves the words in.
pub async fn pick(
    meeting_id: Uuid,
    turns: &[Turn],
    extractor: &dyn Extractor,
    wordbook: &dyn ModuleConnector,
) -> Result<Vec<WordCard>, PortError> {
    let (sentences, uncommon) = candidates(turns);
    if uncommon.is_empty() {
        return Ok(Vec::new());
    }
    let text = format!(
        "Less common words: {}\n\nSentences:\n{}",
        uncommon.join(", "),
        sentences
            .iter()
            .enumerate()
            .map(|(i, s)| format!("{i}. {s}\n"))
            .collect::<String>()
    );
    let answer = extractor.extract(INSTRUCTIONS, &text, &schema()).await?;
    let answer: Answer = serde_json::from_value(answer)
        .map_err(|e| PortError::Failed(format!("meeting words not in the schema: {e}")))?;
    let mut cards: Vec<WordCard> = Vec::new();
    for picked in answer.words {
        if cards.len() == MAX_WORDS {
            break;
        }
        let word = picked.word.split_whitespace().collect::<Vec<_>>().join(" ");
        let Some(sentence) = sentences.get(picked.sentence) else {
            continue;
        };
        let said = picked.as_said.trim().to_lowercase();
        if word.is_empty()
            || word.split(' ').count() > 5
            || said.is_empty()
            || !sentence.to_lowercase().contains(&said)
            || picked.translations.is_empty()
            || cards.iter().any(|c| c.word.eq_ignore_ascii_case(&word))
            || known(wordbook, &word).await
        {
            continue;
        }
        cards.push(WordCard {
            meeting_id,
            word,
            translations: picked.translations,
            definition: picked.definition,
            sentence: sentence.clone(),
            sentence_translation: picked.sentence_translation,
        });
    }
    Ok(cards)
}

/// Already in WordBook (`get_word` answers something other than `null`).
async fn known(wordbook: &dyn ModuleConnector, word: &str) -> bool {
    match wordbook.query("get_word", json!({ "word": word })).await {
        Ok(found) => !found.is_null(),
        Err(e) => {
            log::warn!("WordBook not read for a meeting word: {e}");
            false
        }
    }
}

/// The English sentences (each as said, blanks collapsed) that hold an uncommon word, and those words.
pub fn candidates(turns: &[Turn]) -> (Vec<String>, Vec<String>) {
    let mut sentences = Vec::new();
    let mut uncommon: Vec<String> = Vec::new();
    for turn in turns {
        for sentence in turn.text.unicode_sentences() {
            if sentences.len() == MAX_SENTENCES {
                return (sentences, uncommon);
            }
            let sentence = sentence.split_whitespace().collect::<Vec<_>>().join(" ");
            let words: Vec<String> = sentence.unicode_words().map(str::to_string).collect();
            if !SENTENCE_WORDS.contains(&sentence.split(' ').count()) || !english(&words) {
                continue;
            }
            // Capitalised words are mostly names; the sentence's first word is checked lower-case.
            let rare: Vec<String> = words
                .iter()
                .enumerate()
                .filter(|(i, w)| *i == 0 || w.chars().next().is_some_and(char::is_lowercase))
                .map(|(_, w)| w.to_lowercase())
                .filter(|w| {
                    w.chars().count() >= 4
                        && w.chars()
                            .all(|c| c.is_ascii_alphabetic() || c == '\'' || c == '-')
                        && !COMMON.contains(w.as_str())
                })
                .collect();
            if rare.is_empty() {
                continue;
            }
            for word in rare {
                if !uncommon.contains(&word) {
                    uncommon.push(word);
                }
            }
            if !sentences.contains(&sentence) {
                sentences.push(sentence);
            }
        }
    }
    (sentences, uncommon)
}

fn english(words: &[String]) -> bool {
    let markers = words
        .iter()
        .filter(|w| ENGLISH_MARKERS.contains(&w.to_lowercase().as_str()))
        .count();
    markers >= 2 && markers * 10 >= words.len() * 2
}

fn schema() -> Value {
    let text = json!({ "type": "string", "minLength": 1 });
    json!({
        "type": "object",
        "properties": {
            "words": {
                "type": "array",
                "maxItems": MAX_WORDS,
                "items": {
                    "type": "object",
                    "properties": {
                        "word": text,
                        "as_said": text,
                        "sentence": { "type": "integer", "minimum": 0 },
                        "translations": { "type": "array", "items": text, "minItems": 1, "maxItems": 10 },
                        "definition": text,
                        "sentence_translation": text
                    },
                    "required": ["word", "as_said", "sentence", "translations", "definition", "sentence_translation"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["words"],
        "additionalProperties": false
    })
}
