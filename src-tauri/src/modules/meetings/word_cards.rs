//! RF-54: the meeting words waiting in the Inbox, kept as `meeting_words.json` beside the recordings' folders with
//! the meetings already looked at, so a meeting's words are picked once. Accepting one saves it to WordBook through
//! the outbox with an id made from the meeting and the word: accepting it twice never saves it twice.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use super::manifest;
use crate::core::command::Command;
use crate::modules::wordbook;
use crate::ports::PortError;

const FILE: &str = "meeting_words.json";

/// A word on its way to WordBook: what `save_word` gets, and the meeting it was said in.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordCard {
    pub meeting_id: Uuid,
    pub word: String,
    pub translations: Vec<String>,
    pub definition: String,
    /// As said in the transcript (RF-26), never written by Claude.
    pub sentence: String,
    pub sentence_translation: String,
}

impl WordCard {
    /// The WordBook `save` command; its id is the same every time for this meeting and word.
    pub fn command(&self) -> Command {
        Command {
            id: Uuid::new_v5(&self.meeting_id, self.word.to_lowercase().as_bytes()),
            module: wordbook::ID.into(),
            action: "save".into(),
            payload: json!({
                "word": self.word,
                "translations": self.translations,
                "definition": self.definition,
                "sentence": self.sentence,
                "sentenceTranslation": self.sentence_translation,
            }),
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    cards: Vec<WordCard>,
    /// The meetings whose words were already picked.
    picked: Vec<Uuid>,
}

pub struct WordCards {
    path: PathBuf,
    lock: Mutex<()>,
}

impl WordCards {
    /// `root`: the recordings' folder.
    pub fn new(root: &Path) -> Self {
        Self {
            path: root.join(FILE),
            lock: Mutex::default(),
        }
    }

    pub fn list(&self) -> Vec<WordCard> {
        let _held = self.lock.lock().unwrap();
        self.read().cards
    }

    pub fn picked(&self, meeting: Uuid) -> bool {
        let _held = self.lock.lock().unwrap();
        self.read().picked.contains(&meeting)
    }

    /// The meeting's words; a meeting already picked adds nothing.
    pub fn add(&self, meeting: Uuid, cards: Vec<WordCard>) -> Result<(), PortError> {
        let _held = self.lock.lock().unwrap();
        let mut saved = self.read();
        if saved.picked.contains(&meeting) {
            return Ok(());
        }
        saved.picked.push(meeting);
        saved.cards.extend(cards);
        self.write(&saved)
    }

    /// Accepted or rejected: out of the Inbox.
    pub fn take(&self, meeting: Uuid, word: &str) -> Result<(), PortError> {
        let _held = self.lock.lock().unwrap();
        let mut saved = self.read();
        let Some(at) = saved
            .cards
            .iter()
            .position(|c| c.meeting_id == meeting && c.word == word)
        else {
            return Ok(());
        };
        saved.cards.remove(at);
        self.write(&saved)
    }

    pub fn find(&self, meeting: Uuid, word: &str) -> Option<WordCard> {
        self.list()
            .into_iter()
            .find(|c| c.meeting_id == meeting && c.word == word)
    }

    /// A missing or unreadable file is an empty Inbox.
    fn read(&self) -> Saved {
        fs::read(&self.path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    fn write(&self, saved: &Saved) -> Result<(), PortError> {
        let json = serde_json::to_vec_pretty(saved).expect("word cards always serialize");
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|e| PortError::Failed(e.to_string()))?;
        }
        manifest::write_whole(&self.path, &json).map_err(|e| PortError::Failed(e.to_string()))
    }
}
