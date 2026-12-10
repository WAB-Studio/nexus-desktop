//! The recorder's choices remembered for the next meeting, as Meeting Transcriber remembers the last ones:
//! every Start keeps what it recorded, and Settings › Meetings edits them. A detected call's "Record" takes the
//! microphone and the language from here. Kept as `recording.json` beside the recordings' folders.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::manifest;
use super::sources::{Mic, Others};

const FILE: &str = "recording.json";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Defaults {
    /// "The others": a program's name (`zoom`), chosen when one of its windows is open; `None` all audio.
    pub program: Option<String>,
    /// "Me".
    pub mic: MicChoice,
    /// Deepgram's language (`es`, `en`); `None` mixes Spanish and English.
    pub language: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum MicChoice {
    /// The default communications microphone, whichever it is at the time.
    #[default]
    Default,
    Device {
        id: String,
        name: String,
    },
    None,
}

impl Defaults {
    pub fn chosen(others: &Others, mic: Option<&Mic>, language: Option<String>) -> Self {
        Self {
            program: match others {
                Others::All => None,
                Others::Program(source) => Some(source.name.clone()),
            },
            mic: match mic {
                None => MicChoice::None,
                Some(Mic { id: None, .. }) => MicChoice::Default,
                Some(Mic { id: Some(id), name }) => MicChoice::Device {
                    id: id.clone(),
                    name: name.clone(),
                },
            },
            language,
        }
    }

    /// The microphone to record with; `None` none at all.
    pub fn mic(&self) -> Option<Mic> {
        match &self.mic {
            MicChoice::Default => Some(Mic {
                id: None,
                name: String::new(),
            }),
            MicChoice::Device { id, name } => Some(Mic {
                id: Some(id.clone()),
                name: name.clone(),
            }),
            MicChoice::None => None,
        }
    }
}

/// The defaults when nothing was chosen yet, or the file is unreadable.
pub fn load(root: &Path) -> Defaults {
    fs::read(root.join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub fn save(root: &Path, defaults: &Defaults) -> io::Result<()> {
    fs::create_dir_all(root)?;
    let json = serde_json::to_vec_pretty(defaults).expect("defaults always serialize");
    manifest::write_whole(&root.join(FILE), &json)
}
