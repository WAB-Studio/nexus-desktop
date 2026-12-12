//! The backup key (RF-66): 32 random bytes, shown once as a 24-word BIP39 phrase and used as an age X25519 secret
//! key. Only the public recipient (`age1…`) is ever saved; the phrase and the secret live in memory only.

use std::str::FromStr;

use age::x25519::{Identity, Recipient};
use bech32::{ToBase32, Variant};
use bip39::{Language, Mnemonic};
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use super::BackupError;

pub const WORDS: usize = 24;
/// Words the person types back to show the phrase was written down.
const CHECKED: usize = 3;

/// The secret key's bytes: never logged, never written.
pub struct Secret([u8; 32]);

impl Secret {
    pub fn new() -> Result<Self, BackupError> {
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes).map_err(|e| BackupError::Failed(e.to_string()))?;
        Ok(Self(bytes))
    }

    /// The phrase in Spanish or English.
    pub fn phrase(&self, spanish: bool) -> Vec<String> {
        let language = if spanish {
            Language::Spanish
        } else {
            Language::English
        };
        Mnemonic::from_entropy_in(language, &self.0)
            .expect("32 bytes are a valid BIP39 entropy")
            .words()
            .map(str::to_string)
            .collect()
    }

    /// The secret a phrase was made from, in either language, typed with any spacing, case or missing accents.
    /// Anything that isn't a phrase is `WrongPhrase`.
    pub fn from_phrase(phrase: &str) -> Result<Self, BackupError> {
        let typed: Vec<String> = phrase.split_whitespace().map(plain).collect();
        if typed.len() != WORDS {
            return Err(BackupError::WrongPhrase);
        }
        for language in [Language::Spanish, Language::English] {
            let list = language.word_list();
            let words: Option<Vec<&str>> = typed
                .iter()
                .map(|word| list.iter().copied().find(|w| plain(w) == *word))
                .collect();
            let Some(words) = words else { continue };
            if let Ok(mnemonic) = Mnemonic::parse_in_normalized(language, &words.join(" ")) {
                let entropy = mnemonic.to_entropy();
                let bytes: [u8; 32] = entropy.try_into().map_err(|_| BackupError::WrongPhrase)?;
                return Ok(Self(bytes));
            }
        }
        Err(BackupError::WrongPhrase)
    }

    /// The age identity, built from the bytes in age's own text form.
    pub fn identity(&self) -> Identity {
        let text = bech32::encode("age-secret-key-", self.0.to_base32(), Variant::Bech32)
            .expect("a fixed, valid prefix")
            .to_uppercase();
        Identity::from_str(&text).expect("32 bytes are an X25519 secret key")
    }

    /// The public key, `age1…`, the only part that is saved.
    pub fn recipient(&self) -> String {
        self.identity().to_public().to_string()
    }
}

/// Parses a saved `age1…` key.
pub fn recipient(text: &str) -> Result<Recipient, BackupError> {
    Recipient::from_str(text).map_err(|e| BackupError::Failed(e.to_string()))
}

/// Three different 1-based positions, in increasing order.
pub fn positions() -> Result<Vec<u8>, BackupError> {
    let mut picked = Vec::with_capacity(CHECKED);
    while picked.len() < CHECKED {
        let mut byte = [0u8; 1];
        getrandom::fill(&mut byte).map_err(|e| BackupError::Failed(e.to_string()))?;
        // Below 240, so every position is as likely.
        if byte[0] >= 240 {
            continue;
        }
        let position = byte[0] % WORDS as u8 + 1;
        if !picked.contains(&position) {
            picked.push(position);
        }
    }
    picked.sort_unstable();
    Ok(picked)
}

/// The words typed back match the phrase at `check`, ignoring case and accents.
pub fn matches(phrase: &[String], check: &[u8], typed: &[String]) -> bool {
    check.len() == typed.len()
        && check.iter().zip(typed).all(|(&position, word)| {
            phrase
                .get(usize::from(position).wrapping_sub(1))
                .is_some_and(|expected| plain(expected) == plain(word))
        })
}

/// Lowercase, without accents: «Acción» and «accion» are the same word.
fn plain(word: &str) -> String {
    word.trim()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
}
