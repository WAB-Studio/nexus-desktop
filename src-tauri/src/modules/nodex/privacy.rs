//! RNF-09: Nodex's RC-26 detector, ported from `WAB-Studio/shelf` (`apps/nodex/lib/notes/privacy.ts`) with the same
//! patterns and test cases, so a text Nexus lets through is one Nodex would also accept. It answers a line and a
//! kind, never the value.
//!
//! The `regex` crate has no lookbehind: `(?<![\p{L}\p{N}])` becomes `(?:^|[^\p{L}\p{N}])`, the same for a yes/no
//! match. JavaScript's `\d` and `\w` are ASCII, so they are spelled `[0-9]` and `[A-Za-z0-9_]` here.

use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SecretKind {
    Label,
    Card,
    Token,
    Account,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SecretHit {
    pub line: usize,
    pub kind: SecretKind,
}

/// Accents folded away, so «contraseña» and «contrasena» are one word.
fn fold(text: &str) -> String {
    text.nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
}

const WORDS: &str =
    "contrasena|clave|password|passcode|passphrase|pin|cvv|token|api[ _-]?key|secret|secreto";
const BEFORE: &str = r"(?:^|[^\p{L}\p{N}])";

/// A word that names a secret, then `:` or `=` and something on the same line. The word alone never matches.
static LABEL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r#"{BEFORE}(?:{WORDS})[\s*_"']*[:=]\s*[^\s*_"']"#)).unwrap()
});

/// The same with up to four words between («clave del wifi: hunter22»). A sentence after the colon is prose, so the
/// value must be one word of four characters or more that closes the line.
static NAMED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r#"{BEFORE}(?:{WORDS})(?:\s+[\p{{L}}\p{{N}}_-]+){{1,4}}[\s*_"']*[:=]\s*[^\s*_"']{{4,}}[*_"'.,;]*\s*$"#
    ))
    .unwrap()
});

static TOKENS: LazyLock<[Regex; 4]> = LazyLock::new(|| {
    [
        format!("{BEFORE}sk-[A-Za-z0-9_-]{{16,}}"),
        format!("{BEFORE}gh[pousr]_[A-Za-z0-9_]{{20,}}"),
        r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+".into(),
        "-----BEGIN [A-Z ]*KEY-----".into(),
    ]
    .map(|pattern| Regex::new(&pattern).unwrap())
});

/// 9 to 20 digits within a few characters of the word, on either side.
static ACCOUNT: LazyLock<[Regex; 2]> = LazyLock::new(|| {
    let word = "(?:cuenta|ahorros|corriente)";
    let digits = "([0-9](?:[ -]?[0-9]){8,19})";
    [
        format!("{word}[^0-9]{{0,25}}?{digits}"),
        format!("{digits}[^0-9]{{0,25}}?{word}"),
    ]
    .map(|pattern| Regex::new(&pattern).unwrap())
});

static DIGIT_RUN: LazyLock<Regex> = LazyLock::new(|| Regex::new("[0-9]+(?:[ -][0-9]+)*").unwrap());

pub fn luhn_valid(digits: &str) -> bool {
    let sum: u32 = digits
        .bytes()
        .rev()
        .enumerate()
        .map(|(index, byte)| {
            let digit = u32::from(byte - b'0');
            if index % 2 == 1 {
                (digit * 2) / 10 + (digit * 2) % 10
            } else {
                digit
            }
        })
        .sum();
    sum.is_multiple_of(10)
}

/// The same rule as Nodex's `card_line`: a span of whole digit groups (split on single spaces or dashes) of 13 to
/// 19 digits that passes Luhn. A bare 20-digit run is tested only as itself, so a long serial is never refused.
fn has_card(line: &str) -> bool {
    DIGIT_RUN.find_iter(line).any(|run| {
        let groups: Vec<&str> = run.as_str().split([' ', '-']).collect();
        (0..groups.len()).any(|from| {
            let mut digits = String::new();
            for group in &groups[from..] {
                digits.push_str(group);
                if digits.len() > 19 {
                    break;
                }
                if digits.len() >= 13 && luhn_valid(&digits) {
                    return true;
                }
            }
            false
        })
    })
}

fn has_account(line: &str) -> bool {
    ACCOUNT.iter().any(|pattern| {
        pattern
            .captures(line)
            .is_some_and(|found| found[1].chars().filter(char::is_ascii_digit).count() <= 20)
    })
}

fn kind_of(line: &str) -> Option<SecretKind> {
    let folded = fold(line);
    if LABEL.is_match(&folded) || NAMED.is_match(&folded) {
        Some(SecretKind::Label)
    } else if has_card(line) {
        Some(SecretKind::Card)
    } else if TOKENS.iter().any(|pattern| pattern.is_match(line)) {
        Some(SecretKind::Token)
    } else if has_account(&folded) {
        Some(SecretKind::Account)
    } else {
        None
    }
}

/// The first line of `text` that pairs a secret with its value, or `None`.
pub fn find_secret(text: &str) -> Option<SecretHit> {
    text.lines().enumerate().find_map(|(index, line)| {
        kind_of(line).map(|kind| SecretHit {
            line: index + 1,
            kind,
        })
    })
}
