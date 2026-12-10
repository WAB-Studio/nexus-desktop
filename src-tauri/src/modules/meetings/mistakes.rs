//! Meeting Transcriber's corrections review (R5-10): how a word came out written across the meetings, for the
//! person to tick the forms that are it, and the "possible mistakes" of one meeting: rare words that look like a far
//! more frequent one. MT also weighs Deepgram's confidence per word; Nexus keeps none per word, so a suspect here
//! is only rare and alike.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::Serialize;
use uuid::Uuid;

/// A form at least this alike to the typed word is offered (MT's `CloseEnough`).
const CLOSE_ENOUGH: f64 = 0.6;
/// Shorter words are never suspects.
const SHORTEST_WORD: usize = 4;
/// The look-alike is said at least this many times as often (MT's `FarMoreOften`).
const FAR_MORE_OFTEN: usize = 5;
/// How alike a suspect and its look-alike are (MT's `Alike`).
const ALIKE: f64 = 0.75;

/// A way the typed word came out written: how many times and in how many meetings.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Form {
    pub text: String,
    pub times: usize,
    pub meetings: usize,
}

/// A word of the meeting that may have come out wrong, and the word it looks like.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Suspect {
    pub word: String,
    pub times: usize,
    pub looks_like: String,
    pub looks_like_times: usize,
}

/// Lowercase, without accents or spaces, as MT compares spellings.
fn fold(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            c => c,
        })
        .collect()
}

fn distance(a: &[char], b: &[char]) -> usize {
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut last = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let above = row[j + 1];
            row[j + 1] = (last + usize::from(ca != cb))
                .min(above + 1)
                .min(row[j] + 1);
            last = above;
        }
    }
    row[b.len()]
}

/// 1 for the same spelling, towards 0 the more edits apart.
pub fn resemblance(a: &str, b: &str) -> f64 {
    let (a, b): (Vec<char>, Vec<char>) = (fold(a).chars().collect(), fold(b).chars().collect());
    let longest = a.len().max(b.len());
    if longest == 0 {
        return 1.0;
    }
    1.0 - distance(&a, &b) as f64 / longest as f64
}

/// The words of a text, lowercase.
fn words_of(text: &str) -> Vec<String> {
    text.split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .collect()
}

/// MT's `LikeTyped`: runs of one word fewer to one more than typed, alike enough and not written as typed, most
/// alike first. A longer or shorter run is left out where a run as long as typed is at least as alike.
pub fn forms_like(typed: &str, turns: &[(Uuid, String)]) -> Vec<Form> {
    let k = words_of(typed).len();
    if k == 0 {
        return Vec::new();
    }
    let as_typed = words_of(typed).join(" ");
    let mut counted: BTreeMap<String, (usize, HashSet<Uuid>)> = BTreeMap::new();
    for (meeting, text) in turns {
        let words = words_of(text);
        let run = |start: usize, length: usize| words[start..start + length].join(" ");
        let exact: Vec<(usize, f64)> = (0..(words.len() + 1).saturating_sub(k))
            .map(|start| (start, resemblance(typed, &run(start, k))))
            .collect();
        for length in k.saturating_sub(1).max(1)..=k + 1 {
            for start in 0..(words.len() + 1).saturating_sub(length) {
                let form = run(start, length);
                let alike = resemblance(typed, &form);
                if form == as_typed || alike < CLOSE_ENOUGH {
                    continue;
                }
                let beaten = length != k
                    && exact
                        .iter()
                        .any(|&(s, r)| s + k > start && s < start + length && r >= alike);
                if beaten {
                    continue;
                }
                let seen = counted.entry(form).or_default();
                seen.0 += 1;
                seen.1.insert(*meeting);
            }
        }
    }
    let mut forms: Vec<(f64, Form)> = counted
        .into_iter()
        .map(|(text, (times, meetings))| {
            let alike = resemblance(typed, &text);
            let form = Form {
                text,
                times,
                meetings: meetings.len(),
            };
            (alike, form)
        })
        .collect();
    forms.sort_by(|(a, x), (b, y)| {
        b.total_cmp(a)
            .then(y.times.cmp(&x.times))
            .then(x.text.cmp(&y.text))
    });
    forms.into_iter().map(|(_, form)| form).collect()
}

/// The words of `meeting` said far less often, across every meeting, than a word they look like; none already
/// corrected (`corrected`: wrong texts, any case). Most heard in this meeting first.
pub fn suspects(meeting: Uuid, turns: &[(Uuid, String)], corrected: &[String]) -> Vec<Suspect> {
    let corrected: HashSet<String> = corrected.iter().map(|w| w.to_lowercase()).collect();
    let mut everywhere: HashMap<String, usize> = HashMap::new();
    let mut here: HashMap<String, usize> = HashMap::new();
    for (id, text) in turns {
        for word in words_of(text) {
            if *id == meeting {
                *here.entry(word.clone()).or_default() += 1;
            }
            *everywhere.entry(word).or_default() += 1;
        }
    }
    let mut found: Vec<(usize, Suspect)> = here
        .iter()
        .filter(|(word, _)| {
            fold(word).chars().count() >= SHORTEST_WORD && !corrected.contains(*word)
        })
        .filter_map(|(word, &said_here)| {
            let times = everywhere[word];
            let (looks_like, looks_like_times) = everywhere
                .iter()
                .filter(|(other, n)| *other != word && **n >= FAR_MORE_OFTEN * times)
                // Lengths too far apart can't be alike enough: skipped before comparing spellings.
                .filter(|(other, _)| {
                    let (a, b) = (word.chars().count(), other.chars().count());
                    (a.abs_diff(b) as f64) <= (1.0 - ALIKE) * a.max(b) as f64
                        && resemblance(word, other) >= ALIKE
                })
                .max_by(|(a, n), (b, m)| n.cmp(m).then(b.cmp(a)))?;
            let suspect = Suspect {
                word: word.clone(),
                times,
                looks_like: looks_like.clone(),
                looks_like_times: *looks_like_times,
            };
            Some((said_here, suspect))
        })
        .collect();
    found.sort_by(|(a, x), (b, y)| b.cmp(a).then(x.word.cmp(&y.word)));
    found.into_iter().map(|(_, suspect)| suspect).collect()
}
